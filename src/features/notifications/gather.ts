import { overlapSeconds } from '@/features/analytics/metrics';
import { listPlannerItems } from '@/features/planner/repository';
import { usePomodoro } from '@/features/focus/pomodoro';
import { goalProgress, periodKey } from '@/features/goals/progress';
import { premiumOf, usePremiumStore } from '@/features/premium/state';
import { elapsedSeconds, isActive, timerActivity, timerStatus, useTimerStore } from '@/features/timer/engine';
import i18n from '@/locales/i18n';
import type { Profile } from '@/services/api/contracts';
import { kvGetJson, userKey } from '@/services/database/db';
import { listEntities, listTimeEntries } from '@/services/database/entities';
import { weekStartIndex } from '@/utils/dates';
import { formatDuration, formatMinuteOfDay } from '@/utils/format';
import type { PlanInput } from './plan';
import type { NotificationSettings } from './settings';
import { addDaysToDayKey, deviceTimeZone, isValidTimeZone, zonedParts, zonedTimeToInstant } from './zone';

/** Zone used for wall-clock times: this device's, or the account's time zone when chosen and valid. */
export async function resolveTimeZone(ownerId: string, settings: NotificationSettings) {
  if (settings.timeZone === 'account') {
    const profile = await kvGetJson<Profile>(userKey(ownerId, 'profile')).catch(() => null);
    if (isValidTimeZone(profile?.timeZone)) return profile.timeZone;
  }
  return deviceTimeZone();
}

/** Reads everything the notification planner needs from the local database and the timer stores. */
export async function gatherPlanInput(ownerId: string, settings: NotificationSettings, now = Date.now()): Promise<PlanInput> {
  const timeZone = await resolveTimeZone(ownerId, settings);
  const today = zonedParts(now, timeZone).dayKey;
  const planner = await listPlannerItems(today, addDaysToDayKey(today, 7));

  const dayStart = zonedTimeToInstant(today, 0, timeZone);
  const profile = await kvGetJson<Profile>(userKey(ownerId, 'profile')).catch(() => null);
  const weekStartsOn = weekStartIndex(profile?.weekStartDay);
  const back = (zonedParts(now, timeZone).weekday - weekStartsOn + 7) % 7;
  const weekStartKey = addDaysToDayKey(today, -back);
  const weekStart = zonedTimeToInstant(weekStartKey, 0, timeZone);
  const previousStart = zonedTimeToInstant(addDaysToDayKey(weekStartKey, -7), 0, timeZone);

  const entries = await listTimeEntries(ownerId, { from: new Date(previousStart), until: new Date(now) });
  const sum = (start: number, end: number) => entries.reduce((total, entry) => total + overlapSeconds(entry, start, end), 0);
  const byProject = new Map<string, number>();
  for (const entry of entries) {
    const projectId = entry.activity.projectId;
    if (!projectId) continue;
    byProject.set(projectId, (byProject.get(projectId) ?? 0) + overlapSeconds(entry, weekStart, now));
  }
  const projects = new Map((await listEntities(ownerId, 'Project')).map(project => [project.id, project.data.name]));
  const top = [...byProject.entries()].filter(([, seconds]) => seconds > 0).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([id, seconds]) => ({ name: projects.get(id) ?? '', seconds })).filter(item => item.name);

  // A pomodoro has its own alarms; only the regular timer gets "still running" warnings.
  const snapshot = useTimerStore.getState().snapshot;
  const active = snapshot && isActive(snapshot) && !usePomodoro.getState().session ? snapshot : null;
  const activity = active ? timerActivity(active) : null;
  const timerTitle = activity ? activity.description?.trim() || (activity.projectId ? projects.get(activity.projectId) : null) || i18n.t('timer.untitled') : '';

  // Goals are Premium: their reminder and the weekly score are only planned while it is active.
  const goals = premiumOf(usePremiumStore.getState()) ? (await listEntities(ownerId, 'Goal')).filter(goal => !goal.data.isArchived) : [];
  const goalEntries = goals.length ? await listTimeEntries(ownerId, { from: new Date(previousStart - 86_400_000), until: new Date(now) }) : [];
  const options = { now, timeZone, weekStartsOn, historyLength: 7 };
  const lastDayOfWeek = addDaysToDayKey(weekStartKey, 6) === today;
  const openGoals = goals.map(goal => ({ goal, progress: goalProgress(goal.data, goalEntries, options) }))
    .filter(({ progress }) => !progress.current.met)
    .map(({ goal, progress }) => ({
      id: goal.id, title: goal.data.title, period: goal.data.period, lastDay: goal.data.period === 'Daily' || lastDayOfWeek,
      remainingSeconds: progress.targetSeconds - progress.current.seconds,
      projectId: goal.data.projectId ?? null, categoryId: goal.data.categoryId ?? null,
    }));
  let weekGoals: { met: number; total: number } | null = null;
  if (goals.length) {
    weekGoals = { met: 0, total: 0 };
    const weekKey = periodKey(today, 'Weekly', weekStartsOn);
    for (const goal of goals) {
      const progress = goalProgress(goal.data, goalEntries, options);
      // This week's periods: the week itself, or each day of it up to today.
      const periods = goal.data.period === 'Weekly' ? progress.history.slice(-1) : progress.history.filter(period => period.key >= weekKey);
      weekGoals.total += periods.length;
      weekGoals.met += periods.filter(period => period.met).length;
    }
  }

  return {
    now, settings, timeZone, planner, goals: openGoals, weekGoals,
    timer: active ? {
      id: active.kind === 'local' ? active.id : active.timer.id, title: timerTitle, running: timerStatus(active) === 'Running', elapsedSeconds: elapsedSeconds(active, now),
      projectId: activity?.projectId ?? null, categoryId: activity?.categoryId ?? null,
    } : null,
    trackedTodaySeconds: sum(dayStart, now),
    week: { totalSeconds: sum(weekStart, now), previousSeconds: sum(previousStart, weekStart), top },
    t: (key, options) => (i18n.t as unknown as (key: string, options?: Record<string, unknown>) => string)(key, options),
    formatDuration: seconds => formatDuration(seconds),
    formatMinute: formatMinuteOfDay,
  };
}
