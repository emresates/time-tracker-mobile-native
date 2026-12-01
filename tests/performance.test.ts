// Large-history check: five years of time entries (~18k rows). Measures the indexed queries the screens use.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { getDatabase } from '../src/services/database/db.ts';
import { entryTotals, listTimeEntries, trackedTotals } from '../src/services/database/entities.ts';

test('time-entry queries stay fast with years of data', async () => {
  const db = await getDatabase();
  const owner = randomUUID();
  const projects = Array.from({ length: 12 }, () => randomUUID());
  const tasks = Array.from({ length: 60 }, () => randomUUID());
  const days = 5 * 365;
  const perDay = 10;
  const start = Date.UTC(2021, 0, 1);
  let expectedSeconds = 0;
  await db.withExclusiveTransactionAsync(async tx => {
    for (let day = 0; day < days; day++) {
      for (let n = 0; n < perDay; n++) {
        const begin = start + day * 86_400_000 + n * 3_000_000;
        const duration = 600 + ((day * 7 + n * 13) % 2400);
        expectedSeconds += duration;
        const id = randomUUID();
        const view = {
          id, version: 1, source: 'Timer', durationSeconds: duration, createdAt: '', updatedAt: '',
          startedAt: new Date(begin).toISOString().replace('Z', '+00:00'), endedAt: new Date(begin + duration * 1000).toISOString(),
          activity: { projectId: projects[(day + n) % projects.length], projectTaskId: tasks[(day * 3 + n) % tasks.length], tags: [] },
        };
        await tx.runAsync("INSERT INTO entities (owner_id, entity_type, id, server_version, payload, pending, deleted, updated_at) VALUES (?, 'TimeEntry', ?, 1, ?, 0, 0, '')",
          owner, id, JSON.stringify(view));
      }
    }
  });
  const rows = days * perDay;

  const time = async <T,>(work: () => Promise<T>) => { const t0 = performance.now(); const value = await work(); return { value, ms: performance.now() - t0 }; };
  const week = await time(() => listTimeEntries(owner, { from: new Date(Date.UTC(2024, 5, 3)), until: new Date(Date.UTC(2024, 5, 10)) }));
  const project = await time(() => listTimeEntries(owner, { projectId: projects[0], limit: 30 }));
  const recent = await time(() => listTimeEntries(owner, { limit: 8 }));
  const byProject = await time(() => trackedTotals(owner, 'project'));
  const summary = await time(() => entryTotals(owner));
  const plan = await db.getAllAsync<{ detail: string }>(
    "EXPLAIN QUERY PLAN SELECT id FROM entities WHERE owner_id = ? AND entity_type = 'TimeEntry' AND deleted = 0 AND ended_ms > ? AND started_ms < ?", owner, 0, 1);

  console.log(`  ${rows} entries · week ${week.ms.toFixed(1)} ms (${week.value.length}) · project page ${project.ms.toFixed(1)} ms · ` +
    `recent ${recent.ms.toFixed(1)} ms · totals by project ${byProject.ms.toFixed(1)} ms · summary ${summary.ms.toFixed(1)} ms`);
  assert.equal(week.value.length, 70);
  assert.equal(recent.value.length, 8);
  assert.equal(summary.value.count, rows);
  assert.equal(summary.value.seconds, expectedSeconds);
  assert.equal([...byProject.value.values()].reduce((a, b) => a + b, 0), expectedSeconds);
  assert.ok(plan.some(step => /USING INDEX entries_by_(start|end)/.test(step.detail)), 'range query uses an index: ' + JSON.stringify(plan));
  // Generous ceilings for CI machines; typical laptops are far below.
  assert.ok(week.ms < 150 && recent.ms < 150 && project.ms < 150, 'bounded queries are fast');
  assert.ok(byProject.ms < 400 && summary.ms < 400, 'aggregates are fast');
});
