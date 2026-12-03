import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventsOnDay, isHappening, normalizeCalendarSettings, toCalendarEvents } from '../src/features/calendar/events.ts';

const at = (iso: string) => Date.parse(iso);

test('device events: normalized, colored by calendar, sorted; zero-length and invalid handled', () => {
  const events = toCalendarEvents([
    { id: 'b', calendarId: 'work', title: '  Standup ', startDate: '2026-12-07T09:00:00Z', endDate: '2026-12-07T09:15:00Z' },
    { id: 'a', calendarId: 'home', title: '', startDate: new Date('2026-12-07T08:00:00Z'), endDate: new Date('2026-12-07T08:00:00Z'), location: ' ' },
    { id: 'x', calendarId: 'work', title: 'Broken', startDate: 'nope', endDate: 'nope' },
  ], new Map([['work', '#ff0000']]), '#0000ff', 'Untitled');
  assert.deepEqual(events.map(event => event.title), ['Untitled', 'Standup']);
  assert.equal(events[0].end - events[0].start, 60_000, 'zero-length lasts a minute');
  assert.equal(events[0].color, '#0000ff', 'unknown calendar: fallback color');
  assert.equal(events[0].location, null);
  assert.equal(events[1].color, '#ff0000');
  assert.equal(events[1].key, `b@${at('2026-12-07T09:00:00Z')}`, 'one key per occurrence');
});

test('a day: all-day events apart, timed ones overlapping the day (also across midnight)', () => {
  const events = toCalendarEvents([
    { id: 'all', calendarId: 'c', title: 'Holiday', startDate: '2026-12-07T00:00:00Z', endDate: '2026-12-08T00:00:00Z', allDay: true },
    { id: 'night', calendarId: 'c', title: 'Flight', startDate: '2026-12-06T22:00:00Z', endDate: '2026-12-07T02:00:00Z' },
    { id: 'next', calendarId: 'c', title: 'Tomorrow', startDate: '2026-12-08T00:00:00Z', endDate: '2026-12-08T01:00:00Z' },
  ], new Map(), '#000', 'x');
  const day = eventsOnDay(events, at('2026-12-07T00:00:00Z'), at('2026-12-08T00:00:00Z'));
  assert.deepEqual(day.allDay.map(event => event.id), ['all']);
  assert.deepEqual(day.timed.map(event => event.id), ['night']);
});

test('happening now, and settings keep only valid values', () => {
  const event = { start: 1000, end: 2000, allDay: false };
  assert.equal(isHappening(event, 1500), true);
  assert.equal(isHappening(event, 2000), false);
  assert.equal(isHappening({ ...event, allDay: true }, 1500), false);
  assert.deepEqual(normalizeCalendarSettings({ enabled: 'yes' as never, hidden: ['a', 3 as never] }), { enabled: false, hidden: ['a'] });
  assert.deepEqual(normalizeCalendarSettings(null), { enabled: false, hidden: [] });
});
