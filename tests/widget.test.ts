import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWidgetTimeline, type WidgetInput } from '../src/features/widgets/snapshot.ts';
import { zonedTimeToInstant } from '../src/features/notifications/zone.ts';
import type { PlannerItem } from '../src/features/planner/repository.ts';

const IST = 'Europe/Istanbul';
const at = (day: string, h: number, m = 0) => zonedTimeToInstant(day, h * 60 + m, IST);
const item = (patch: Partial<PlannerItem>): PlannerItem => ({
  id: 'x', title: 'Spor', notes: null, date: '2026-12-07', startMinute: 18 * 60, durationMinutes: 60, color: 'green',
  projectId: null, categoryId: null, completed: false, seriesId: null, rule: null, ...patch,
});

const input = (patch: Partial<WidgetInput> = {}): WidgetInput => ({
  now: at('2026-12-07', 9),
  today: { dayStart: at('2026-12-07', 0), dayLabel: 'Monday', trackedSeconds: 2 * 3600, planner: [
    item({ id: 'a', title: 'Yazılım', startMinute: 9 * 60, durationMinutes: 480 }), item({ id: 'b' }), item({ id: 'c', title: 'Kitap', startMinute: 22 * 60, durationMinutes: 30, completed: true }),
  ] },
  tomorrow: { dayStart: at('2026-12-08', 0), dayLabel: 'Tuesday', trackedSeconds: 0, planner: [item({ id: 'd', date: '2026-12-08', startMinute: 10 * 60 })] },
  timer: null,
  week: { totalSeconds: 10 * 3600, top: [{ name: 'Backend', seconds: 4 * 3600, color: ['#000000', '#ffffff'] }, { name: 'Spor', seconds: 3600, color: ['#111111', '#eeeeee'] }] },
  labels: { today: 'Today', next: 'Next', now: 'Now', nothingPlanned: '-', allDone: 'done', week: 'Week', startTimer: 'Start', paused: 'Paused', planned: 'Planned', openPlanner: 'Open' },
  colorOf: () => ['#257DE0', '#338CED'],
  instantOf: (key, minute) => zonedTimeToInstant(key, minute, IST),
  formatDuration: seconds => `${Math.round(seconds / 60)}m`, formatClock: seconds => `${Math.round(seconds)}s`,
  formatMinute: minute => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, '0')}`,
  plannedLabel: (done, total) => `${done}/${total}`,
  ...patch,
});

test('timeline refreshes at every block boundary and switches to tomorrow at midnight', () => {
  const entries = buildWidgetTimeline(input());
  const times = entries.map(entry => entry.date.getTime());
  for (const boundary of [at('2026-12-07', 9), at('2026-12-07', 17), at('2026-12-07', 18), at('2026-12-07', 19), at('2026-12-08', 0), at('2026-12-08', 10), at('2026-12-08', 11)]) {
    assert.ok(times.includes(boundary), new Date(boundary).toISOString());
  }
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  const today = entries[0].props;
  assert.equal(today.dayLabel, 'Monday');
  assert.equal(today.trackedLabel, '120m');
  assert.equal(today.plannedLabel, '1/3');
  assert.deepEqual(today.items.map(entry => entry.title), ['Yazılım', 'Spor', 'Kitap']);
  assert.equal(today.items[0].end - today.items[0].start, 8 * 3600_000);
  assert.deepEqual(today.top.map(project => project.fraction), [1, 0.25]);
  const midnight = entries.find(entry => entry.date.getTime() === at('2026-12-08', 0))!.props;
  assert.equal(midnight.dayLabel, 'Tuesday');
  assert.equal(midnight.trackedLabel, '0m', 'a new day starts at zero');
  assert.deepEqual(midnight.items.map(entry => entry.id), ['d']);
});

test('a running timer makes today’s total count up natively; a pomodoro counts down to its phase end', () => {
  const now = at('2026-12-07', 9);
  const timer = buildWidgetTimeline(input({ timer: { kind: 'timer', title: 'Yazılım', detail: 'Backend', color: ['#1', '#2'], running: true, elapsedSeconds: 600, remainingSeconds: null } }))[0].props;
  assert.equal(timer.todayEffectiveStart, now - (2 * 3600 + 600) * 1000);
  assert.equal(timer.timer!.effectiveStart, now - 600_000);
  assert.equal(timer.timer!.endsAt, null);

  const pomodoro = buildWidgetTimeline(input({ timer: { kind: 'pomodoro', title: 'Yazılım', detail: 'Focus', color: ['#1', '#2'], running: true, elapsedSeconds: 300, remainingSeconds: 1200 } }));
  assert.equal(pomodoro[0].props.timer!.endsAt, now + 1_200_000);
  assert.equal(pomodoro[0].props.todayEffectiveStart, null, 'pomodoro focus time is saved per phase, not counted live');
  assert.ok(pomodoro.some(entry => entry.date.getTime() === now + 1_200_000), 'refresh when the phase ends');

  const paused = buildWidgetTimeline(input({ timer: { kind: 'timer', title: 'x', detail: '', color: ['#1', '#2'], running: false, elapsedSeconds: 75, remainingSeconds: null } }))[0].props;
  assert.equal(paused.todayEffectiveStart, null);
  assert.equal(paused.timer!.staticLabel, '75s');
});
