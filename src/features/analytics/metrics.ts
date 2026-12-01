// Pure, deterministic time analytics. No React Native imports: covered by Node tests.
import type { TimeEntry } from '../../services/api/contracts';

type EntryLike = Pick<TimeEntry, 'startedAt' | 'endedAt' | 'durationSeconds' | 'activity'>;

/**
 * Seconds of `entry` that fall inside [start, end). Timer entries exclude pauses, so the tracked duration is
 * spread proportionally over the wall-clock interval instead of counting the paused gaps.
 */
export function overlapSeconds(entry: EntryLike, start: number, end: number) {
  const started = Date.parse(entry.startedAt);
  const ended = Date.parse(entry.endedAt);
  if (!(ended > started)) return 0;
  const overlap = Math.min(ended, end) - Math.max(started, start);
  if (overlap <= 0) return 0;
  return entry.durationSeconds * (overlap / (ended - started));
}

export function totalIn(entries: EntryLike[], start: Date, end: Date) {
  return entries.reduce((sum, entry) => sum + overlapSeconds(entry, start.getTime(), end.getTime()), 0);
}

export function dailyTotals(entries: EntryLike[], days: Date[], dayEnd: (day: Date) => Date) {
  return days.map(day => ({ day, seconds: totalIn(entries, day, dayEnd(day)) }));
}

export function breakdown(entries: EntryLike[], start: Date, end: Date, keyOf: (entry: EntryLike) => string | null) {
  const totals = new Map<string | null, number>();
  for (const entry of entries) {
    const seconds = overlapSeconds(entry, start.getTime(), end.getTime());
    if (seconds <= 0) continue;
    const key = keyOf(entry);
    totals.set(key, (totals.get(key) ?? 0) + seconds);
  }
  return [...totals].map(([key, seconds]) => ({ key, seconds })).sort((a, b) => b.seconds - a.seconds);
}

/** 7×24 matrix of seconds by local weekday (0 = Sunday) and hour, splitting entries at hour boundaries. */
export function hourlyMatrix(entries: EntryLike[], start: Date, end: Date) {
  const matrix = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const entry of entries) {
    const from = Math.max(Date.parse(entry.startedAt), start.getTime());
    const to = Math.min(Date.parse(entry.endedAt), end.getTime());
    if (!(to > from)) continue;
    const cursor = new Date(from);
    cursor.setMinutes(0, 0, 0);
    while (cursor.getTime() < to) {
      const hourStart = cursor.getTime();
      const next = new Date(cursor);
      next.setHours(cursor.getHours() + 1);
      const seconds = overlapSeconds(entry, Math.max(hourStart, from), Math.min(next.getTime(), to));
      matrix[cursor.getDay()][cursor.getHours()] += seconds;
      cursor.setTime(next.getTime());
    }
  }
  return matrix;
}

/** Relative change from `previous` to `current`; null when there is no baseline to compare against. */
export function change(current: number, previous: number) {
  if (previous <= 0) return null;
  return (current - previous) / previous;
}

export function sumBy<T>(items: T[], value: (item: T) => number) {
  return items.reduce((sum, item) => sum + value(item), 0);
}

/** Tracked seconds per task id (all time). */
export function secondsByTask(entries: EntryLike[]) {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    const id = entry.activity.projectTaskId;
    if (id) totals.set(id, (totals.get(id) ?? 0) + entry.durationSeconds);
  }
  return totals;
}

export function secondsByProject(entries: EntryLike[]) {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    const id = entry.activity.projectId;
    if (id) totals.set(id, (totals.get(id) ?? 0) + entry.durationSeconds);
  }
  return totals;
}
