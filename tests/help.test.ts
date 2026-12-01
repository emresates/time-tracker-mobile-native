import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { helpEn } from '../src/features/help/content/en.ts';
import { helpTr } from '../src/features/help/content/tr.ts';
import { helpArticleIds, searchArticles } from '../src/features/help/helpModel.ts';
import { stepsFor, tourStatus, tourTargets, type TourFacts } from '../src/features/help/tourModel.ts';

/** Every route the app defines, as Expo Router paths ("(tabs)" groups and "index" dropped). */
function appRoutes(dir = 'app', prefix = ''): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return appRoutes(path, /^\(.*\)$/.test(name) ? prefix : `${prefix}/${name}`);
    if (!name.endsWith('.tsx') || name.startsWith('_')) return [];
    const base = name.replace(/\.tsx$/, '');
    return [base === 'index' ? prefix || '/' : `${prefix}/${base}`];
  });
}

test('help content: both languages have the same articles, valid links and related topics', () => {
  const routes = new Set(appRoutes());
  for (const content of [helpTr, helpEn]) {
    assert.deepEqual(content.articles.map(article => article.id).sort(), [...helpArticleIds].sort());
    for (const article of content.articles) {
      assert.ok(article.sections.length, article.id);
      if (article.action) assert.ok(routes.has(article.action.href), `${article.id} → ${article.action.href}`);
      for (const other of article.related ?? []) assert.ok(helpArticleIds.includes(other) && other !== article.id, `${article.id} related ${other}`);
    }
  }
  const shape = (content: typeof helpTr) => content.articles.map(article => [article.id, article.group, article.sections.length, article.action?.href, article.related]);
  assert.deepEqual(shape(helpTr), shape(helpEn), 'translations line up');
  for (const href of Object.values(tourTargets)) assert.ok(routes.has(href), href);
});

test('help search ignores case and Turkish accents, and ranks title matches first', () => {
  const ids = (query: string) => searchArticles(helpTr.articles, query, 'tr').map(article => article.id);
  assert.equal(ids('POMODORO')[0], 'pomodoro');
  assert.ok(ids('bildirim').includes('notifications'));
  assert.ok(ids('sessiz saat').includes('notifications'), 'all words must match');
  assert.ok(ids('widget eklemek').includes('widgets'));
  assert.equal(ids('kategori')[0], 'categories');
  assert.deepEqual(ids('xyzzy'), []);
  assert.equal(ids('').length, helpTr.articles.length);
  assert.ok(searchArticles(helpTr.articles, 'esitleme', 'tr').some(article => article.id === 'sync'), 'ş/ş typed without accents');
});

test('tour steps tick off from real data; manual steps from flags; widget only on iOS', () => {
  const none: TourFacts = { entries: 0, plannerBlocks: 0, projects: 0, pomodoroEntries: 0, pomodoroRunning: false, notificationsGranted: false, notificationsEnabled: true };
  const fresh = tourStatus(none, {}, 'ios');
  assert.equal(fresh.total, 7);
  assert.equal(fresh.done, 0);
  assert.equal(fresh.next, 'timer');
  assert.equal(tourStatus(none, {}, 'android').total, 6);
  assert.ok(!stepsFor('android').includes('widget'));

  const used = tourStatus({ ...none, entries: 3, projects: 1, pomodoroRunning: true, notificationsGranted: true }, { insights: true }, 'ios');
  assert.deepEqual(used.steps.filter(step => step.done).map(step => step.id), ['timer', 'pomodoro', 'project', 'insights', 'notifications']);
  assert.equal(used.next, 'plan');
  assert.equal(tourStatus({ ...none, notificationsGranted: true, notificationsEnabled: false }, {}, 'ios').steps.find(step => step.id === 'notifications')!.done, false,
    'permission alone is not enough when the master switch is off');
  const all = tourStatus({ ...none, entries: 1, plannerBlocks: 1, projects: 1, pomodoroEntries: 1, notificationsGranted: true }, { insights: true, widget: true }, 'ios');
  assert.equal(all.complete, true);
  assert.equal(all.next, null);
  assert.equal(tourStatus(null, { timer: true }, 'ios').done, 1, 'before data loads, flags still count');
});
