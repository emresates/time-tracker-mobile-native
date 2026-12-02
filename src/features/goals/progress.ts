import { bucketStart, type ReportEntry } from '@/features/analytics/report';
import { addDaysToDayKey, zonedParts, zonedTimeToInstant } from '@/features/notifications/zone';
import type { GoalInput, GoalPeriod } from '@/services/api/contracts';

/**
 * Goal progress, computed on the device from time entries (pure: shared by the app and the tests).
 *
 * A period is a local calendar day or week (weeks start on the account's week start day). Time counts toward the
 * period it was tracked in; paused entries spread their tracked time over their span, like the analytics report.
 * The streak counts consecutive periods that reached the target, ending with the current period when it is already
 * reached, or with the previous one otherwise (the current period can still be completed, so it doesn't break it).
 */
export type GoalPeriodResult = { key: string; seconds: number; met: boolean };
export type GoalProgress = {
  current: GoalPeriodResult;
  targetSeconds: number;
  /** 0…1 for the progress bar. */
  ratio: number;
  streak: number;
  best: number;
  /** The last `historyLength` periods, oldest first, ending with the current one. */
  history: GoalPeriodResult[];
};

export function goalMatches(goal: Pick<GoalInput, 'categoryId' | 'projectId'>, entry: ReportEntry) {
  if (goal.projectId) return entry.activity.projectId === goal.projectId;
  if (goal.categoryId) return entry.activity.categoryId === goal.categoryId;
  return true;
}

/** Tracked seconds per local day ("YYYY-MM-DD") of the entries `goal` counts. */
export function secondsByDay(entries: ReportEntry[], goal: Pick<GoalInput, 'categoryId' | 'projectId'>, timeZone: string) {
  const days = new Map<string, number>();
  for (const entry of entries) {
    if (!goalMatches(goal, entry)) continue;
    const start = Date.parse(entry.startedAt);
    const end = Date.parse(entry.endedAt);
    if (!(end > start) || !(entry.durationSeconds > 0)) continue;
    let cursor = start;
    let key = zonedParts(start, timeZone).dayKey;
    // Bounded: an entry spans at most a few days.
    for (let guard = 0; cursor < end && guard < 400; guard++) {
      const next = Math.min(zonedTimeToInstant(addDaysToDayKey(key, 1), 0, timeZone), end);
      if (next > cursor) days.set(key, (days.get(key) ?? 0) + entry.durationSeconds * ((next - cursor) / (end - start)));
      cursor = next;
      key = addDaysToDayKey(key, 1);
    }
  }
  return days;
}

export const periodKey = (dayKey: string, period: GoalPeriod, weekStartsOn: number) =>
  period === 'Daily' ? dayKey : bucketStart(dayKey, 'week', weekStartsOn);
const previousPeriod = (key: string, period: GoalPeriod) => addDaysToDayKey(key, period === 'Daily' ? -1 : -7);

export function goalProgress(goal: GoalInput, entries: ReportEntry[], options: { now: number; timeZone: string; weekStartsOn: number; historyLength?: number }): GoalProgress {
  const { now, timeZone, weekStartsOn, historyLength = 7 } = options;
  const targetSeconds = goal.targetMinutes * 60;
  const perPeriod = new Map<string, number>();
  for (const [day, seconds] of secondsByDay(entries, goal, timeZone)) {
    const key = periodKey(day, goal.period, weekStartsOn);
    perPeriod.set(key, (perPeriod.get(key) ?? 0) + seconds);
  }
  // Whole seconds, like everywhere else; a period is met when the rounded total reaches the target.
  const result = (key: string): GoalPeriodResult => {
    const seconds = Math.round(perPeriod.get(key) ?? 0);
    return { key, seconds, met: seconds >= targetSeconds };
  };
  const currentKey = periodKey(zonedParts(now, timeZone).dayKey, goal.period, weekStartsOn);
  const current = result(currentKey);

  let streak = 0;
  for (let key = current.met ? currentKey : previousPeriod(currentKey, goal.period); result(key).met; key = previousPeriod(key, goal.period)) streak++;

  // Longest run over every period that has time (periods without time end a run).
  const metKeys = [...perPeriod.keys()].filter(key => key <= currentKey && result(key).met).sort();
  let best = 0;
  let run = 0;
  let last: string | null = null;
  for (const key of metKeys) {
    run = last !== null && previousPeriod(key, goal.period) === last ? run + 1 : 1;
    best = Math.max(best, run);
    last = key;
  }

  const history: GoalPeriodResult[] = [];
  for (let index = 0, key = currentKey; index < historyLength; index++, key = previousPeriod(key, goal.period)) history.unshift(result(key));
  return { current, targetSeconds, ratio: targetSeconds ? Math.min(1, current.seconds / targetSeconds) : 0, streak, best: Math.max(best, streak), history };
}

/** Upper bound of a target, in minutes. */
export const maxTargetMinutes = (period: GoalPeriod) => (period === 'Daily' ? 1440 : 10080);
