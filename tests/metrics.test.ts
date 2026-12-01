import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectBreakdown, recordedOn } from '../src/features/dashboard/metrics.ts';
import type { TimeEntry } from '../src/services/api/contracts.ts';

test('date summaries apportion overlapping time without duplicating duration', () => {
  const entry: TimeEntry = {
    id: '1', version: 1, activity: { projectId: 'project' }, source: 'Timer', durationSeconds: 1800,
    startedAt: '2026-11-30T23:30:00Z', endedAt: '2026-12-01T00:30:00Z',
    createdAt: '2026-12-01T00:30:00Z', updatedAt: '2026-12-01T00:30:00Z',
  };
  const midnight = new Date('2026-12-01T00:00:00Z');
  const next = new Date('2026-12-02T00:00:00Z');
  assert.equal(recordedOn([entry], new Date('2026-11-30T00:00:00Z'), midnight), 900);
  assert.equal(recordedOn([entry], midnight, next), 900);
  assert.deepEqual(projectBreakdown([entry], midnight, next), [['project', 900]]);
});
