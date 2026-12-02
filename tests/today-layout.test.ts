import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readStoredLayout } from '../src/features/dashboard/layout.ts';

const visible = (layout: { id: string; visible: boolean }[]) => layout.filter(item => item.visible).map(item => item.id);

test('simplified Today: distribution hidden by default, quick actions gone, old layouts migrated once', () => {
  assert.deepEqual(visible(readStoredLayout(null)), ['overview', 'timer', 'goals', 'timeline', 'tasks']);
  // v1: bare array with quick actions and a visible distribution, in a custom order.
  const v1 = [{ id: 'tasks', visible: true }, { id: 'quickActions', visible: true }, { id: 'distribution', visible: true }, { id: 'overview', visible: false }];
  assert.deepEqual(readStoredLayout(v1 as never).map(item => item.id), ['tasks', 'distribution', 'overview', 'timer', 'goals', 'timeline']);
  assert.deepEqual(visible(readStoredLayout(v1 as never)), ['tasks', 'timer', 'goals', 'timeline']);
  // v2: the user's choice is kept, distribution included.
  const v2 = { version: 2 as const, widgets: [{ id: 'distribution' as const, visible: true }] };
  assert.ok(visible(readStoredLayout(v2)).includes('distribution'));
});

test('widgets added later go after the widget that precedes them by default', () => {
  const saved = { version: 2 as const, widgets: [
    { id: 'tasks' as const, visible: true }, { id: 'timer' as const, visible: true }, { id: 'overview' as const, visible: true },
    { id: 'timeline' as const, visible: false }, { id: 'distribution' as const, visible: false },
  ] };
  assert.deepEqual(readStoredLayout(saved).map(item => item.id), ['tasks', 'timer', 'goals', 'overview', 'timeline', 'distribution']);
});
