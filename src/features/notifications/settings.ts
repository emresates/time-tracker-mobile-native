import { create } from 'zustand';
import { useSession } from '@/services/api/session';
import { kvGetJson, kvSetJson, userKey } from '@/services/database/db';

/**
 * Per-account notification preferences, stored on this device (kept on sign-out like other device settings).
 * Minutes are minutes after local midnight in the chosen time zone.
 */
export type NotificationSettings = {
  /** Master switch for everything the app schedules. */
  enabled: boolean;
  /** Reminder before a planned one-off activity. */
  activityReminder: boolean;
  /** Minutes before the start for activity reminders. */
  reminderMinutes: number;
  /** Notification when a planned activity starts. */
  activityStart: boolean;
  /** Reminders and start notifications for recurring activities. */
  recurring: boolean;
  /** Nudge when a planned activity started a few minutes ago and no matching timer runs. */
  missedStart: boolean;
  /** Evening nudge on days with nothing tracked. */
  idleReminder: boolean;
  idleReminderMinute: number;
  idleReminderDays: 'all' | 'weekdays';
  /** Evening reminder about goals not reached yet (Premium, like goals). */
  goalReminder: boolean;
  goalReminderMinute: number;
  /** Warning when a timer has been running for a long time. */
  timerReminder: boolean;
  timerReminderHours: number;
  dailySummary: boolean;
  dailySummaryMinute: number;
  weeklySummary: boolean;
  /** 0 = Sunday … 6 = Saturday. */
  weeklySummaryDay: number;
  weeklySummaryMinute: number;
  dailyPlan: boolean;
  dailyPlanMinute: number;
  /** Pomodoro phase alarms. */
  pomodoro: boolean;
  /** During quiet hours notifications arrive silently (no sound, no screen wake). */
  quietHours: boolean;
  quietStart: number;
  quietEnd: number;
  /** Wall-clock times follow this device's zone, or the account's time zone from the profile. */
  timeZone: 'device' | 'account';
};

export const defaultNotificationSettings: NotificationSettings = {
  enabled: true,
  activityReminder: true, reminderMinutes: 10, activityStart: true, recurring: true, missedStart: true,
  idleReminder: true, idleReminderMinute: 18 * 60, idleReminderDays: 'weekdays',
  goalReminder: true, goalReminderMinute: 20 * 60,
  timerReminder: true, timerReminderHours: 2,
  dailySummary: true, dailySummaryMinute: 21 * 60,
  weeklySummary: true, weeklySummaryDay: 0, weeklySummaryMinute: 20 * 60,
  dailyPlan: true, dailyPlanMinute: 8 * 60,
  pomodoro: true,
  quietHours: true, quietStart: 23 * 60, quietEnd: 7 * 60,
  timeZone: 'device',
};

export const reminderMinuteOptions = [0, 5, 10, 15, 30, 60];
export const timerReminderHourOptions = [1, 2, 3, 4, 6, 8];

const clampMinute = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? ((Math.round(value) % 1440) + 1440) % 1440 : fallback;

export function normalizeSettings(input: Partial<NotificationSettings> | null | undefined): NotificationSettings {
  const value = { ...defaultNotificationSettings, ...(input ?? {}) };
  return {
    ...value,
    reminderMinutes: Math.min(240, Math.max(0, Math.round(value.reminderMinutes))),
    timerReminderHours: Math.min(24, Math.max(1, Math.round(value.timerReminderHours))),
    weeklySummaryDay: Math.min(6, Math.max(0, Math.round(value.weeklySummaryDay))),
    dailySummaryMinute: clampMinute(value.dailySummaryMinute, defaultNotificationSettings.dailySummaryMinute),
    weeklySummaryMinute: clampMinute(value.weeklySummaryMinute, defaultNotificationSettings.weeklySummaryMinute),
    dailyPlanMinute: clampMinute(value.dailyPlanMinute, defaultNotificationSettings.dailyPlanMinute),
    idleReminderMinute: clampMinute(value.idleReminderMinute, defaultNotificationSettings.idleReminderMinute),
    idleReminderDays: value.idleReminderDays === 'all' ? 'all' : 'weekdays',
    goalReminderMinute: clampMinute(value.goalReminderMinute, defaultNotificationSettings.goalReminderMinute),
    quietStart: clampMinute(value.quietStart, defaultNotificationSettings.quietStart),
    quietEnd: clampMinute(value.quietEnd, defaultNotificationSettings.quietEnd),
    timeZone: value.timeZone === 'account' ? 'account' : 'device',
  };
}

export const notificationSettingsKey = 'notificationSettings';

type Store = { settings: NotificationSettings; loaded: boolean };
export const useNotificationSettings = create<Store>(() => ({ settings: defaultNotificationSettings, loaded: false }));

const settingsListeners = new Set<() => void>();
/** Fired after settings change, so the schedule can be rebuilt. */
export function onNotificationSettingsChanged(listener: () => void) {
  settingsListeners.add(listener);
  return () => { settingsListeners.delete(listener); };
}

export async function loadNotificationSettings() {
  const owner = useSession.getState().ownerId;
  const stored = owner ? await kvGetJson<Partial<NotificationSettings>>(userKey(owner, notificationSettingsKey)).catch(() => null) : null;
  useNotificationSettings.setState({ settings: normalizeSettings(stored), loaded: true });
}

export async function updateNotificationSettings(patch: Partial<NotificationSettings>) {
  const settings = normalizeSettings({ ...useNotificationSettings.getState().settings, ...patch });
  useNotificationSettings.setState({ settings });
  const owner = useSession.getState().ownerId;
  if (owner) await kvSetJson(userKey(owner, notificationSettingsKey), settings);
  settingsListeners.forEach(listener => listener());
}

export function resetNotificationSettings() {
  useNotificationSettings.setState({ settings: defaultNotificationSettings, loaded: false });
}
