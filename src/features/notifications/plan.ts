// Notification planner: turns local data (planner, timer, tracked time) and the user's settings into the list of
// notifications that should be pending with the OS. Pure and deterministic, so it is covered by Node tests; the
// scheduler (scheduler.ts) only diffs this list against what is pending.
import type { PlannerItem } from '@/features/planner/repository';
import type { NotificationSettings } from './settings';
import { addDaysToDayKey, minuteOfDay, zonedParts, zonedTimeToInstant } from './zone';

export type NotificationKind =
  | 'activityReminder' | 'activityStart' | 'missedStart' | 'timerReminder' | 'idleReminder' | 'goalReminder'
  | 'dailySummary' | 'weeklySummary' | 'dailyPlan';

export type PlannedNotification = {
  /** Stable per logical notification, so unchanged ones are not rescheduled. */
  id: string;
  kind: NotificationKind;
  at: number;
  title: string;
  body: string;
  /** Inside quiet hours: delivered without sound or screen wake. */
  silent: boolean;
  /** Deep link opened on tap. */
  url: string;
  /** Notification category (action buttons), if any. */
  category?: 'activity' | 'timer';
  data?: Record<string, unknown>;
};

export type Translate = (key: string, options?: Record<string, unknown>) => string;

export type PlanInput = {
  now: number;
  settings: NotificationSettings;
  timeZone: string;
  /** Planner items (singles and expanded occurrences) from today to at least 7 days ahead, as day keys in `timeZone`. */
  planner: PlannerItem[];
  /** Running or paused timer, with its elapsed seconds at `now`. */
  /** `id` identifies the timer session, so a notification's Stop button only ever acts on the session it was made for. */
  timer: { id: string; title: string; running: boolean; elapsedSeconds: number; projectId?: string | null; categoryId?: string | null } | null;
  /** Seconds of saved time entries in today's window (excluding a running timer). */
  trackedTodaySeconds: number;
  /** Current week so far and the previous full week, plus the top projects of this week. */
  week: { totalSeconds: number; previousSeconds: number; top: { name: string; seconds: number }[] };
  /**
   * Goals that are not yet reached in their current period (Premium; empty otherwise). `lastDay` is true when today
   * is the last day of the period, so a weekly goal is only nudged on the day it can still be saved.
   */
  goals?: { id: string; title: string; remainingSeconds: number; period: 'Daily' | 'Weekly'; lastDay: boolean; projectId: string | null; categoryId: string | null }[];
  /** Goal periods of this week so far and how many reached their target (Premium; null without goals). */
  weekGoals?: { met: number; total: number } | null;
  t: Translate;
  formatDuration: (seconds: number) => string;
  formatMinute: (minute: number) => string;
};

export const MAX_SCHEDULED = 50;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Summaries further ahead than this would show stale numbers, so they carry a generic text instead. */
const FRESH_WINDOW = DAY;
/** A planned activity without a matching timer this long after its start gets a nudge. */
export const MISSED_START_MINUTES = 10;

type Scope = { projectId?: string | null; categoryId?: string | null };
/** Whether a running timer counts for something planned or a goal: same project, else same category, else anything. */
export function timerCovers(timer: Scope, target: Scope) {
  if (target.projectId) return timer.projectId === target.projectId;
  if (target.categoryId) return timer.categoryId === target.categoryId;
  return true;
}

export function isQuiet(at: number, settings: NotificationSettings, timeZone: string) {
  if (!settings.quietHours || settings.quietStart === settings.quietEnd) return false;
  const minute = minuteOfDay(at, timeZone);
  return settings.quietStart < settings.quietEnd
    ? minute >= settings.quietStart && minute < settings.quietEnd
    : minute >= settings.quietStart || minute < settings.quietEnd;
}

export function buildNotificationPlan(input: PlanInput): PlannedNotification[] {
  const { now, settings, timeZone: zone, t } = input;
  if (!settings.enabled) return [];
  const result: Omit<PlannedNotification, 'silent'>[] = [];
  const today = zonedParts(now, zone).dayKey;
  const range = (item: PlannerItem) => `${input.formatMinute(item.startMinute)} – ${input.formatMinute((item.startMinute + item.durationMinutes) % 1440)}`;

  // Planned activities: a reminder before, and a notification at the start. Next 48 hours, refreshed on every change.
  const plannerHorizon = now + 2 * DAY;
  for (const item of input.planner) {
    if (item.completed) continue;
    const recurring = !!item.seriesId;
    if (recurring && !settings.recurring) continue;
    const start = zonedTimeToInstant(item.date, item.startMinute, zone);
    if (start > plannerHorizon) continue;
    const data = {
      itemId: item.id,
      activity: { projectId: item.projectId, projectTaskId: null, categoryId: item.categoryId, description: item.title },
    };
    const url = `lifetracker://planner/edit?id=${encodeURIComponent(item.id)}`;
    const remind = recurring ? settings.recurring && settings.activityReminder : settings.activityReminder;
    const reminderAt = start - settings.reminderMinutes * 60_000;
    // A zero-minute reminder is the start notification; do not send both.
    if (remind && reminderAt > now && !(settings.reminderMinutes === 0 && settings.activityStart)) {
      result.push({
        id: `lt-remind-${item.id}`, kind: 'activityReminder', at: reminderAt, url, category: 'activity', data,
        title: settings.reminderMinutes === 0 ? t('notifications.content.startTitle', { title: item.title })
          : t('notifications.content.reminderTitle', { title: item.title, minutes: settings.reminderMinutes }),
        body: `${range(item)}${recurring ? ` · ${t('notifications.content.recurring')}` : ''}`,
      });
    }
    if (settings.activityStart && start > now) {
      result.push({
        id: `lt-start-${item.id}`, kind: 'activityStart', at: start, url, category: 'activity', data,
        title: t('notifications.content.startTitle', { title: item.title }),
        body: `${range(item)} · ${t('notifications.content.startBody')}`,
      });
    }
    // Still not started a while after its start: suggest starting the timer (gone as soon as a matching timer runs).
    // A paused timer isn't tracking anything: it doesn't count (the plan is rebuilt when it resumes).
    const missedAt = start + MISSED_START_MINUTES * 60_000;
    const covered = !!input.timer?.running && timerCovers(input.timer, item);
    if (settings.missedStart && missedAt > now && !covered && missedAt < start + item.durationMinutes * 60_000) {
      result.push({
        id: `lt-missed-${item.id}`, kind: 'missedStart', at: missedAt, url, category: 'activity', data,
        title: t('notifications.content.missedTitle', { title: item.title, minutes: MISSED_START_MINUTES }),
        body: t('notifications.content.missedBody'),
      });
    }
  }

  // Nothing tracked by the evening: a gentle nudge. Today only when nothing is tracked or running yet; the next days
  // are re-checked whenever the app opens or time is tracked.
  if (settings.idleReminder) {
    for (let offset = 0; offset < 3; offset++) {
      const day = addDaysToDayKey(today, offset);
      const at = zonedTimeToInstant(day, settings.idleReminderMinute, zone);
      if (at <= now) continue;
      const weekday = zonedParts(at, zone).weekday;
      if (settings.idleReminderDays === 'weekdays' && (weekday === 0 || weekday === 6)) continue;
      if (day === today && (input.trackedTodaySeconds >= 60 || input.timer)) continue;
      result.push({
        id: `lt-idle-${day}`, kind: 'idleReminder', at, url: 'lifetracker://timer/start',
        title: t('notifications.content.idleTitle'), body: t('notifications.content.idleBody'),
      });
    }
  }

  // Goals still open tonight (data is only known for today). A running timer that counts is projected to that time.
  if (settings.goalReminder && input.goals?.length) {
    const at = zonedTimeToInstant(today, settings.goalReminderMinute, zone);
    if (at > now) {
      const open = input.goals
        .filter(goal => goal.period === 'Daily' || goal.lastDay)
        .map(goal => {
          const projected = input.timer?.running && timerCovers(input.timer, goal) ? (at - now) / 1000 : 0;
          return { ...goal, remainingSeconds: goal.remainingSeconds - projected };
        })
        .filter(goal => goal.remainingSeconds >= 60)
        .sort((a, b) => a.remainingSeconds - b.remainingSeconds);
      if (open.length) {
        const first = open[0];
        result.push({
          id: `lt-goal-${today}`, kind: 'goalReminder', at, url: 'lifetracker://goals',
          title: open.length === 1
            ? t('notifications.content.goalTitle', { title: first.title, time: input.formatDuration(first.remainingSeconds) })
            : t('notifications.content.goalsTitle', { count: open.length }),
          body: open.length === 1 ? t(first.period === 'Daily' ? 'notifications.content.goalBodyDay' : 'notifications.content.goalBodyWeek')
            : open.slice(0, 3).map(goal => `${goal.title} ${input.formatDuration(goal.remainingSeconds)}`).join(' · '),
        });
      }
    }
  }

  // A timer left running: warn after N hours, then again at 2N and 3N.
  if (settings.timerReminder && input.timer?.running) {
    for (let step = 1; step <= 3; step++) {
      const at = now + (step * settings.timerReminderHours * 3600 - input.timer.elapsedSeconds) * 1000;
      if (at <= now) continue;
      const hours = step * settings.timerReminderHours;
      result.push({
        id: `lt-timer-${step}`, kind: 'timerReminder', at, url: 'lifetracker://timer', category: 'timer', data: { timerId: input.timer.id },
        title: t('notifications.content.timerTitle', { count: hours }),
        body: t('notifications.content.timerBody', { title: input.timer.title }),
      });
    }
  }

  // Morning plan for the next 7 days (planner data is local, so the content is known in advance).
  if (settings.dailyPlan) {
    for (let offset = 0; offset < 7; offset++) {
      const day = addDaysToDayKey(today, offset);
      const at = zonedTimeToInstant(day, settings.dailyPlanMinute, zone);
      if (at <= now) continue;
      const items = input.planner.filter(item => item.date === day && !item.completed).sort((a, b) => a.startMinute - b.startMinute);
      if (!items.length) continue;
      const shown = items.slice(0, 3).map(item => `${input.formatMinute(item.startMinute)} ${item.title}`);
      if (items.length > 3) shown.push(t('notifications.content.more', { count: items.length - 3 }));
      result.push({
        id: `lt-plan-${day}`, kind: 'dailyPlan', at, url: 'lifetracker://planner?view=agenda',
        title: t('notifications.content.planTitle', { count: items.length }), body: shown.join(' · '),
      });
    }
  }

  // Daily summary: today's total (with a running timer projected to the delivery time), tomorrow's as a generic note.
  if (settings.dailySummary) {
    for (let offset = 0; offset < 2; offset++) {
      const day = addDaysToDayKey(today, offset);
      const at = zonedTimeToInstant(day, settings.dailySummaryMinute, zone);
      if (at <= now) continue;
      const fresh = day === today && at - now <= FRESH_WINDOW;
      let body = t('notifications.content.summaryGeneric');
      if (fresh) {
        const running = input.timer?.running ? input.timer.elapsedSeconds + (at - now) / 1000 : 0;
        const seconds = input.trackedTodaySeconds + Math.min(running, (at - zonedTimeToInstant(day, 0, zone)) / 1000);
        const planned = input.planner.filter(item => item.date === day);
        const done = planned.filter(item => item.completed).length;
        body = seconds >= 60 ? t('notifications.content.dailyBody', { duration: input.formatDuration(seconds) }) : t('notifications.content.dailyEmpty');
        if (planned.length) body += ` ${t('notifications.content.plansDone', { done, total: planned.length })}`;
      }
      result.push({ id: `lt-daily-${day}`, kind: 'dailySummary', at, url: 'lifetracker://insights', title: t('notifications.content.dailyTitle'), body });
    }
  }

  // Weekly report on the chosen weekday.
  if (settings.weeklySummary) {
    const weekday = zonedParts(now, zone).weekday;
    for (let offset = (settings.weeklySummaryDay - weekday + 7) % 7; offset <= 7; offset += 7) {
      const day = addDaysToDayKey(today, offset);
      const at = zonedTimeToInstant(day, settings.weeklySummaryMinute, zone);
      if (at <= now) continue;
      let body = t('notifications.content.weeklyGeneric');
      if (at - now <= FRESH_WINDOW) {
        const { totalSeconds, previousSeconds, top } = input.week;
        const running = input.timer?.running ? input.timer.elapsedSeconds + (at - now) / 1000 : 0;
        const total = totalSeconds + running;
        body = t('notifications.content.weeklyBody', { duration: input.formatDuration(total) });
        if (previousSeconds > 0) {
          const change = Math.round(((total - previousSeconds) / previousSeconds) * 100);
          body += ` ${t(change >= 0 ? 'notifications.content.weeklyUp' : 'notifications.content.weeklyDown', { percent: Math.abs(change) })}`;
        }
        if (top[0]) body += ` ${t('notifications.content.weeklyTop', { name: top[0].name, duration: input.formatDuration(top[0].seconds) })}`;
        if (input.weekGoals?.total) body += ` ${t('notifications.content.weeklyGoals', { met: input.weekGoals.met, total: input.weekGoals.total })}`;
      }
      result.push({ id: `lt-weekly-${day}`, kind: 'weeklySummary', at, url: 'lifetracker://recap', title: t('notifications.content.weeklyTitle'), body });
      break;
    }
  }

  // The OS keeps a limited number of pending notifications (64 on iOS, shared with pomodoro alarms): nearest first.
  return result
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
    .slice(0, MAX_SCHEDULED)
    .map(item => ({ ...item, silent: isQuiet(item.at, settings, zone) }));
}
