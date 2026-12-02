// Advanced analytics report, computed on the device from local data. Pure (no React Native): covered by Node tests.
// The backend computes the same report at GET /api/v1/analytics/report with the same definitions, so the app can
// show either one: the server's when online, this one offline.
import type { Activity } from '../../services/api/contracts';
import { addDaysToDayKey, zonedParts, zonedTimeToInstant } from '../notifications/zone';

export type ReportBucket = 'day' | 'week' | 'month';

export type ReportQuery = {
  /** Inclusive local calendar days (yyyy-MM-dd). */
  from: string;
  to: string;
  timeZone: string;
  bucket?: ReportBucket;
  /** 0 = Sunday. */
  weekStartsOn: number;
  projectIds?: string[];
  categoryIds?: string[];
  tags?: string[];
};

export type ReportEntry = { id: string; startedAt: string; endedAt: string; durationSeconds: number; activity: Activity };
export type ReportSession = {
  startedAt: string;
  projectId?: string | null;
  categoryId?: string | null;
  focusSeconds: number;
  breakSeconds: number;
  completedRounds: number;
  interruptedRounds: number;
};

export type DaySeconds = { date: string; seconds: number };
export type Comparison = { id: string | null; seconds: number; previousSeconds: number; change: number | null; share: number };

export type AnalyticsReport = {
  from: string;
  to: string;
  timeZone: string;
  bucket: ReportBucket;
  weekStartsOn: number;
  totals: {
    seconds: number; previousSeconds: number; change: number | null; entries: number; activeDays: number; days: number;
    averagePerDay: number; averagePerActiveDay: number;
  };
  trend: { start: string; seconds: number; entries: number }[];
  categories: Comparison[];
  projects: Comparison[];
  pomodoro: {
    sessions: number; completedRounds: number; interruptedRounds: number; completionRate: number | null;
    focusSeconds: number; breakSeconds: number; averageSessionFocusSeconds: number; averageRoundsPerSession: number;
    activeDays: number; longestStreakDays: number; bestDay: DaySeconds | null; byHour: number[]; shareOfTotal: number;
  };
  records: {
    longestEntry: { id: string; seconds: number; startedAt: string } | null;
    bestDay: DaySeconds | null;
    bestWeek: { start: string; seconds: number } | null;
    bestMonth: { start: string; seconds: number } | null;
    longestStreakDays: number;
    currentStreakDays: number;
    totalSeconds: number;
    totalEntries: number;
    firstEntryDate: string | null;
  };
  averages: { perWeekday: number[]; averageEntrySeconds: number; averageStartMinute: number | null; averageEndMinute: number | null };
  hourly: {
    matrix: number[][]; byHour: number[]; peakHour: number | null; peakWeekday: number | null;
    partsOfDay: { night: number; morning: number; afternoon: number; evening: number };
  };
};

export const POMODORO_TAG = 'pomodoro';
const HOUR = 3_600_000;

/** Whole seconds, halves away from zero (same as the server's MidpointRounding.AwayFromZero). */
const whole = (value: number) => Math.sign(value) * Math.round(Math.abs(value));
const ratio = (value: number) => Math.sign(value) * Math.round(Math.abs(value) * 10_000) / 10_000;
const changeOf = (current: number, previous: number) => (previous > 0 ? ratio((current - previous) / previous) : null);

/** Weekday of a calendar day (0 = Sunday). */
export function weekdayOf(dayKey: string) {
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function daysInclusive(from: string, to: string) {
  const days: string[] = [];
  for (let key = from; key <= to; key = addDaysToDayKey(key, 1)) days.push(key);
  return days;
}

export function defaultBucket(days: number): ReportBucket {
  return days <= 31 ? 'day' : days <= 183 ? 'week' : 'month';
}

export function bucketStart(dayKey: string, bucket: ReportBucket, weekStartsOn: number) {
  if (bucket === 'day') return dayKey;
  if (bucket === 'month') return `${dayKey.slice(0, 7)}-01`;
  return addDaysToDayKey(dayKey, -((weekdayOf(dayKey) - weekStartsOn + 7) % 7));
}

/** Seconds of an entry inside [from, to): its tracked seconds spread evenly over its wall-clock interval. */
export function secondsWithin(entry: ReportEntry, from: number, to: number) {
  const start = Date.parse(entry.startedAt);
  const end = Date.parse(entry.endedAt);
  if (!(end > start)) return 0;
  const overlap = Math.min(end, to) - Math.max(start, from);
  return overlap > 0 ? entry.durationSeconds * (overlap / (end - start)) : 0;
}

export function matchesFilters(entry: ReportEntry, query: Pick<ReportQuery, 'projectIds' | 'categoryIds' | 'tags'>) {
  if (query.projectIds?.length && !query.projectIds.includes(entry.activity.projectId ?? '')) return false;
  if (query.categoryIds?.length && !query.categoryIds.includes(entry.activity.categoryId ?? '')) return false;
  if (query.tags?.length) {
    const wanted = query.tags.map(tag => tag.toLocaleLowerCase('en'));
    if (!(entry.activity.tags ?? []).some(tag => wanted.includes(tag.toLocaleLowerCase('en')))) return false;
  }
  return true;
}

const isPomodoro = (entry: ReportEntry) => (entry.activity.tags ?? []).some(tag => tag.toLowerCase() === POMODORO_TAG);

/** Splits an entry over local days (within [from, to)): day key → seconds. */
function splitByDay(entry: ReportEntry, from: number, to: number, zone: string, into: Map<string, number>) {
  let cursor = Math.max(Date.parse(entry.startedAt), from);
  const end = Math.min(Date.parse(entry.endedAt), to);
  while (cursor < end) {
    const key = zonedParts(cursor, zone).dayKey;
    const next = Math.min(zonedTimeToInstant(addDaysToDayKey(key, 1), 0, zone), end);
    if (next <= cursor) break;
    into.set(key, (into.get(key) ?? 0) + secondsWithin(entry, cursor, next));
    cursor = next;
  }
}

/** Splits an entry over local hours (within [from, to)), calling back with weekday, hour and seconds. */
function splitByHour(entry: ReportEntry, from: number, to: number, zone: string, add: (weekday: number, hour: number, seconds: number) => void) {
  let cursor = Math.max(Date.parse(entry.startedAt), from);
  const end = Math.min(Date.parse(entry.endedAt), to);
  while (cursor < end) {
    const parts = zonedParts(cursor, zone);
    const hourStart = cursor - (parts.minute * 60 + parts.second) * 1000 - (cursor % 1000 + 1000) % 1000;
    const next = Math.min(hourStart + HOUR, end);
    if (next <= cursor) break;
    add(parts.weekday, parts.hour, secondsWithin(entry, cursor, next));
    cursor = next;
  }
}

function longestRun(sortedKeys: string[]) {
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const key of sortedKeys) {
    run = previous !== null && addDaysToDayKey(previous, 1) === key ? run + 1 : 1;
    best = Math.max(best, run);
    previous = key;
  }
  return best;
}

/** Highest value, compared in whole seconds (as the server does); the earliest key wins ties. */
function best(map: Map<string, number>) {
  let top: { key: string; seconds: number } | null = null;
  for (const key of [...map.keys()].sort()) {
    const seconds = map.get(key)!;
    if (seconds > 0 && (!top || whole(seconds) > whole(top.seconds))) top = { key, seconds };
  }
  return top;
}

/** Index of the highest value in whole seconds; the lowest index wins ties; null when nothing is above zero. */
function peakOf(values: number[]) {
  let index: number | null = null;
  values.forEach((value, at) => { if (value > 0 && (index === null || whole(value) > whole(values[index]))) index = at; });
  return index;
}

function comparison(current: Map<string | null, number>, previous: Map<string | null, number>, total: number): Comparison[] {
  const ids = new Set([...current.keys(), ...previous.keys()]);
  return [...ids]
    .map(id => ({ id, raw: current.get(id) ?? 0, rawPrevious: previous.get(id) ?? 0 }))
    .filter(item => item.raw > 0 || item.rawPrevious > 0)
    // Same order as the server: whole seconds, then previous whole seconds, then id (no id first, then ordinal).
    .sort((a, b) => whole(b.raw) - whole(a.raw) || whole(b.rawPrevious) - whole(a.rawPrevious) || compareIds(a.id, b.id))
    .map(item => ({
      id: item.id, seconds: whole(item.raw), previousSeconds: whole(item.rawPrevious), change: changeOf(item.raw, item.rawPrevious),
      share: total > 0 ? ratio(item.raw / total) : 0,
    }));
}

export function buildReport(allEntries: ReportEntry[], allSessions: ReportSession[], query: ReportQuery, now = Date.now()): AnalyticsReport {
  const zone = query.timeZone;
  const days = daysInclusive(query.from, query.to);
  const bucket = query.bucket ?? defaultBucket(days.length);
  const dayStart = (key: string) => zonedTimeToInstant(key, 0, zone);
  const rangeStart = dayStart(query.from);
  const rangeEnd = dayStart(addDaysToDayKey(query.to, 1));
  const previousStart = dayStart(addDaysToDayKey(query.from, -days.length));
  const inRange = (ms: number) => ms >= rangeStart && ms < rangeEnd;

  const entries = allEntries.filter(entry => matchesFilters(entry, query));
  const sessions = allSessions.filter(session =>
    (!query.projectIds?.length || query.projectIds.includes(session.projectId ?? ''))
    && (!query.categoryIds?.length || query.categoryIds.includes(session.categoryId ?? '')));

  // --- Totals, per day, trend ---------------------------------------------------------------------------------
  const perDay = new Map<string, number>();
  const pomodoroPerDay = new Map<string, number>();
  let total = 0;
  let previousTotal = 0;
  let overlapping = 0;
  const byCategory = new Map<string | null, number>();
  const byCategoryPrevious = new Map<string | null, number>();
  const byProject = new Map<string | null, number>();
  const byProjectPrevious = new Map<string | null, number>();
  const matrix = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const pomodoroByHour = new Array<number>(24).fill(0);
  let pomodoroFocus = 0;
  const firstStart = new Map<string, number>();
  const lastEnd = new Map<string, number>();

  for (const entry of entries) {
    const start = Date.parse(entry.startedAt);
    const end = Date.parse(entry.endedAt);
    const current = secondsWithin(entry, rangeStart, rangeEnd);
    const previous = secondsWithin(entry, previousStart, rangeStart);
    if (start < rangeEnd && end > rangeStart) overlapping += 1;
    total += current;
    previousTotal += previous;
    const category = entry.activity.categoryId ?? null;
    const project = entry.activity.projectId ?? null;
    if (current > 0) {
      byCategory.set(category, (byCategory.get(category) ?? 0) + current);
      byProject.set(project, (byProject.get(project) ?? 0) + current);
    }
    if (previous > 0) {
      byCategoryPrevious.set(category, (byCategoryPrevious.get(category) ?? 0) + previous);
      byProjectPrevious.set(project, (byProjectPrevious.get(project) ?? 0) + previous);
    }
    if (current <= 0) continue;

    const pieces = new Map<string, number>();
    splitByDay(entry, rangeStart, rangeEnd, zone, pieces);
    for (const [key, seconds] of pieces) {
      perDay.set(key, (perDay.get(key) ?? 0) + seconds);
      if (seconds <= 0) continue;
      // First start / last end per active day; entries crossing midnight count from 00:00 / until 24:00.
      const startMinute = start < dayStart(key) ? 0 : minuteOf(start, zone);
      const endMinute = end >= dayStart(addDaysToDayKey(key, 1)) ? 1440 : minuteOf(end, zone);
      firstStart.set(key, Math.min(firstStart.get(key) ?? 1440, startMinute));
      lastEnd.set(key, Math.max(lastEnd.get(key) ?? 0, endMinute));
    }
    const pomodoro = isPomodoro(entry);
    if (pomodoro) {
      pomodoroFocus += current;
      for (const [key, seconds] of pieces) pomodoroPerDay.set(key, (pomodoroPerDay.get(key) ?? 0) + seconds);
    }
    splitByHour(entry, rangeStart, rangeEnd, zone, (weekday, hour, seconds) => {
      matrix[weekday][hour] += seconds;
      if (pomodoro) pomodoroByHour[hour] += seconds;
    });
  }

  const activeDays = days.filter(key => (perDay.get(key) ?? 0) > 0);
  const trendBuckets = new Map<string, { seconds: number; entries: number }>();
  for (const key of days) {
    const start = bucketStart(key, bucket, query.weekStartsOn);
    const item = trendBuckets.get(start) ?? { seconds: 0, entries: 0 };
    item.seconds += perDay.get(key) ?? 0;
    trendBuckets.set(start, item);
  }
  for (const entry of entries) {
    const start = Date.parse(entry.startedAt);
    if (!inRange(start)) continue;
    const item = trendBuckets.get(bucketStart(zonedParts(start, zone).dayKey, bucket, query.weekStartsOn));
    if (item) item.entries += 1;
  }

  // --- Pomodoro ------------------------------------------------------------------------------------------------
  const rangeSessions = sessions.filter(session => inRange(Date.parse(session.startedAt)));
  const completed = rangeSessions.reduce((sum, session) => sum + session.completedRounds, 0);
  const interrupted = rangeSessions.reduce((sum, session) => sum + session.interruptedRounds, 0);
  const pomodoroDays = days.filter(key => (pomodoroPerDay.get(key) ?? 0) > 0);
  const pomodoroBest = best(new Map(days.map(key => [key, pomodoroPerDay.get(key) ?? 0])));

  // --- Records (all time) ---------------------------------------------------------------------------------------
  const allDays = new Map<string, number>();
  let longest: ReportEntry | null = null;
  let firstEntry: number | null = null;
  for (const entry of entries) {
    splitByDay(entry, -Infinity, Infinity, zone, allDays);
    if (!longest || entry.durationSeconds > longest.durationSeconds
      || (entry.durationSeconds === longest.durationSeconds && Date.parse(entry.startedAt) < Date.parse(longest.startedAt))) longest = entry;
    const start = Date.parse(entry.startedAt);
    if (firstEntry === null || start < firstEntry) firstEntry = start;
  }
  const weeks = new Map<string, number>();
  const months = new Map<string, number>();
  for (const [key, seconds] of allDays) {
    const week = bucketStart(key, 'week', query.weekStartsOn);
    const month = bucketStart(key, 'month', query.weekStartsOn);
    weeks.set(week, (weeks.get(week) ?? 0) + seconds);
    months.set(month, (months.get(month) ?? 0) + seconds);
  }
  const activeAllTime = [...allDays].filter(([, seconds]) => seconds > 0).map(([key]) => key).sort();
  const activeSet = new Set(activeAllTime);
  const today = zonedParts(now, zone).dayKey;
  let streakEnd = activeSet.has(today) ? today : activeSet.has(addDaysToDayKey(today, -1)) ? addDaysToDayKey(today, -1) : null;
  let currentStreak = 0;
  while (streakEnd && activeSet.has(streakEnd)) { currentStreak += 1; streakEnd = addDaysToDayKey(streakEnd, -1); }
  const bestDay = best(allDays);
  const bestWeek = best(weeks);
  const bestMonth = best(months);

  // --- Averages ---------------------------------------------------------------------------------------------------
  const weekdayTotals = new Array<number>(7).fill(0);
  const weekdayCounts = new Array<number>(7).fill(0);
  for (const key of days) {
    const weekday = weekdayOf(key);
    weekdayTotals[weekday] += perDay.get(key) ?? 0;
    weekdayCounts[weekday] += 1;
  }
  const startedInRange = entries.filter(entry => inRange(Date.parse(entry.startedAt)));
  const mean = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  const startMinutes = activeDays.map(key => firstStart.get(key)).filter((value): value is number => value !== undefined);
  const endMinutes = activeDays.map(key => lastEnd.get(key)).filter((value): value is number => value !== undefined);
  const averageStart = mean(startMinutes);
  const averageEnd = mean(endMinutes);

  // --- Hourly -------------------------------------------------------------------------------------------------------
  const byHour = Array.from({ length: 24 }, (_, hour) => matrix.reduce((sum, row) => sum + row[hour], 0));
  const rowTotals = matrix.map(row => row.reduce((sum, value) => sum + value, 0));
  const sumHours = (from: number, to: number) => byHour.slice(from, to).reduce((sum, value) => sum + value, 0);

  return {
    from: query.from, to: query.to, timeZone: zone, bucket, weekStartsOn: query.weekStartsOn,
    totals: {
      seconds: whole(total), previousSeconds: whole(previousTotal), change: changeOf(total, previousTotal), entries: overlapping,
      activeDays: activeDays.length, days: days.length, averagePerDay: whole(total / days.length),
      averagePerActiveDay: activeDays.length ? whole(total / activeDays.length) : 0,
    },
    trend: [...trendBuckets].map(([start, item]) => ({ start, seconds: whole(item.seconds), entries: item.entries })),
    categories: comparison(byCategory, byCategoryPrevious, total),
    projects: comparison(byProject, byProjectPrevious, total),
    pomodoro: {
      sessions: rangeSessions.length, completedRounds: completed, interruptedRounds: interrupted,
      completionRate: completed + interrupted > 0 ? ratio(completed / (completed + interrupted)) : null,
      focusSeconds: whole(pomodoroFocus), breakSeconds: whole(rangeSessions.reduce((sum, session) => sum + session.breakSeconds, 0)),
      averageSessionFocusSeconds: rangeSessions.length ? whole(rangeSessions.reduce((sum, session) => sum + session.focusSeconds, 0) / rangeSessions.length) : 0,
      averageRoundsPerSession: rangeSessions.length ? ratio(completed / rangeSessions.length) : 0,
      activeDays: pomodoroDays.length, longestStreakDays: longestRun(pomodoroDays),
      bestDay: pomodoroBest ? { date: pomodoroBest.key, seconds: whole(pomodoroBest.seconds) } : null,
      byHour: pomodoroByHour.map(whole), shareOfTotal: total > 0 ? ratio(pomodoroFocus / total) : 0,
    },
    records: {
      longestEntry: longest ? { id: longest.id, seconds: longest.durationSeconds, startedAt: longest.startedAt } : null,
      bestDay: bestDay ? { date: bestDay.key, seconds: whole(bestDay.seconds) } : null,
      bestWeek: bestWeek ? { start: bestWeek.key, seconds: whole(bestWeek.seconds) } : null,
      bestMonth: bestMonth ? { start: bestMonth.key, seconds: whole(bestMonth.seconds) } : null,
      longestStreakDays: longestRun(activeAllTime), currentStreakDays: currentStreak,
      totalSeconds: whole(entries.reduce((sum, entry) => sum + entry.durationSeconds, 0)), totalEntries: entries.length,
      firstEntryDate: firstEntry === null ? null : zonedParts(firstEntry, zone).dayKey,
    },
    averages: {
      perWeekday: weekdayTotals.map((seconds, weekday) => (weekdayCounts[weekday] ? whole(seconds / weekdayCounts[weekday]) : 0)),
      averageEntrySeconds: startedInRange.length ? whole(startedInRange.reduce((sum, entry) => sum + entry.durationSeconds, 0) / startedInRange.length) : 0,
      averageStartMinute: averageStart === null ? null : whole(averageStart),
      averageEndMinute: averageEnd === null ? null : whole(averageEnd),
    },
    hourly: {
      matrix: matrix.map(row => row.map(whole)), byHour: byHour.map(whole), peakHour: peakOf(byHour), peakWeekday: peakOf(rowTotals),
      partsOfDay: { night: whole(sumHours(0, 6)), morning: whole(sumHours(6, 12)), afternoon: whole(sumHours(12, 18)), evening: whole(sumHours(18, 24)) },
    },
  };
}

function compareIds(a: string | null, b: string | null) {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

function minuteOf(ms: number, zone: string) {
  const parts = zonedParts(ms, zone);
  return parts.hour * 60 + parts.minute;
}
