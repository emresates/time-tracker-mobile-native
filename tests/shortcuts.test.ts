import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMMAND_MAX_AGE_MS, parseCommands, planCommand, type CommandContext, type ShortcutCommand } from '../src/features/shortcuts/commands.ts';

const now = Date.parse('2026-12-04T10:00:00Z');
const command = (action: ShortcutCommand['action'], projectId: string | null = null): ShortcutCommand => ({ id: action, action, at: now, projectId });
const context = (overrides: Partial<CommandContext> = {}): CommandContext => ({
  running: false, runningProjectId: null, projects: new Map([['p1', { categoryId: 'c1' }]]),
  lastActivity: { projectId: 'p2', categoryId: 'c2', description: 'Coding', tags: [] }, ...overrides,
});

test('shortcut commands: parsed, deduplicated, stale and junk dropped, oldest first', () => {
  const json = JSON.stringify([
    { id: 'b', action: 'stop', at: now - 1000 },
    { id: 'a', action: 'start', at: now - 2000, projectId: 'p1' },
    { id: 'a', action: 'start', at: now - 2000 },
    { id: 'old', action: 'toggle', at: now - COMMAND_MAX_AGE_MS - 1 },
    { id: 'bad', action: 'delete', at: now },
    null,
  ]);
  assert.deepEqual(parseCommands(json, now), [
    { id: 'a', action: 'start', at: now - 2000, projectId: 'p1' },
    { id: 'b', action: 'stop', at: now - 1000, projectId: null },
  ]);
  assert.deepEqual(parseCommands('not json', now), []);
  assert.deepEqual(parseCommands('{}', now), []);
});

test('shortcut commands: stop and toggle', () => {
  assert.deepEqual(planCommand(command('stop'), context({ running: true })), { kind: 'stop' });
  assert.deepEqual(planCommand(command('stop'), context()), { kind: 'notRunning' });
  assert.deepEqual(planCommand(command('toggle'), context({ running: true })), { kind: 'stop' });
  assert.deepEqual(planCommand(command('toggle'), context()),
    { kind: 'start', activity: { projectId: 'p2', categoryId: 'c2', description: 'Coding', tags: [] }, replace: false }, 'continues the last activity');
  assert.deepEqual(planCommand(command('toggle'), context({ lastActivity: null })), { kind: 'choose' }, 'nothing to continue');
});

test('shortcut commands: start a project or continue', () => {
  assert.deepEqual(planCommand(command('start', 'p1'), context()), { kind: 'start', activity: { projectId: 'p1', categoryId: 'c1' }, replace: false });
  assert.deepEqual(planCommand(command('start', 'p1'), context({ running: true, runningProjectId: 'p9' })),
    { kind: 'start', activity: { projectId: 'p1', categoryId: 'c1' }, replace: true }, 'switches from another project');
  assert.deepEqual(planCommand(command('start', 'p1'), context({ running: true, runningProjectId: 'p1' })), { kind: 'alreadyRunning' });
  assert.deepEqual(planCommand(command('start', 'gone'), context()), { kind: 'choose' }, 'deleted project');
  assert.deepEqual(planCommand(command('start'), context({ running: true })), { kind: 'alreadyRunning' });
  assert.equal(planCommand(command('start'), context()).kind, 'start');
});
