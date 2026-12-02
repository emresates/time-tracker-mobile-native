import * as Notifications from 'expo-notifications';
import { channels, configureNotifications, content, dateTrigger } from './os';
import type { PlannedNotification } from './plan';

/** Identifiers of notifications owned by this scheduler (pomodoro alarms use their own prefix). */
export const PLAN_PREFIX = 'lt-';

// Data (timer session, activity) is part of the signature: a reminder made for an earlier timer session is replaced
// even when its time and text happen to match the new one.
const signature = (item: PlannedNotification) => `${item.at}|${item.title}|${item.body}|${item.silent ? 1 : 0}|${JSON.stringify(item.data ?? null)}`;

const channelFor = (item: PlannedNotification) => item.silent ? channels.quiet
  : item.kind === 'timerReminder' ? channels.timer
    : item.kind === 'dailySummary' || item.kind === 'weeklySummary' || item.kind === 'dailyPlan' ? channels.summaries
      : channels.reminders;

/**
 * Makes the OS's pending notifications match `plan`: unchanged ones stay, changed ones are replaced, stale ones are
 * cancelled. Returns how many of ours are pending afterwards.
 */
export async function applyNotificationPlan(plan: PlannedNotification[], granted: boolean) {
  await configureNotifications();
  const pending = (await Notifications.getAllScheduledNotificationsAsync()).filter(item => item.identifier.startsWith(PLAN_PREFIX));
  const wanted = new Map((granted ? plan : []).map(item => [item.id, item]));
  for (const existing of pending) {
    const next = wanted.get(existing.identifier);
    if (next && existing.content.data?.sig === signature(next)) wanted.delete(existing.identifier);
    else await Notifications.cancelScheduledNotificationAsync(existing.identifier);
  }
  for (const item of wanted.values()) {
    await Notifications.scheduleNotificationAsync({
      identifier: item.id,
      content: content({ title: item.title, body: item.body, silent: item.silent, category: item.category, data: { ...item.data, url: item.url, kind: item.kind, sig: signature(item) } }),
      trigger: dateTrigger(item.at, channelFor(item)),
    });
  }
  return granted ? plan.length : 0;
}

export async function cancelPlannedNotifications() {
  const pending = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(pending.filter(item => item.identifier.startsWith(PLAN_PREFIX))
    .map(item => Notifications.cancelScheduledNotificationAsync(item.identifier)));
}

/** Removes this app's notifications already shown in the notification centre (they may carry another account's titles). */
export async function dismissDeliveredNotifications() {
  await Notifications.dismissAllNotificationsAsync();
}
