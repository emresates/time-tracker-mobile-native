import * as Notifications from 'expo-notifications';
import i18n from '@/locales/i18n';
import { isQuiet } from '@/features/notifications/plan';
import { channels, configureNotifications, content, dateTrigger, requestNotificationPermission } from '@/features/notifications/os';
import { useNotificationSettings } from '@/features/notifications/settings';
import { deviceTimeZone } from '@/features/notifications/zone';
import type { PomodoroSession } from './pomodoro';
import { upcomingTransitions } from './schedule';

/**
 * Local notifications at pomodoro phase boundaries, scheduled ahead with the OS so they fire while the app is
 * suspended or closed. Rescheduled from scratch on every session change (pause, skip, stop cancel them).
 * Follows the notification settings: the "Pomodoro" switch, the master switch and quiet hours (silent delivery).
 */
const prefix = 'pomodoro-';

export const ensureNotificationPermission = requestNotificationPermission;

async function cancelAll() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter(item => item.identifier.startsWith(prefix))
    .map(item => Notifications.cancelScheduledNotificationAsync(item.identifier)));
}

export async function schedulePomodoroAlarms(session: PomodoroSession | null) {
  try {
    await configureNotifications();
    await cancelAll();
    const { settings } = useNotificationSettings.getState();
    if (!session || !settings.enabled || !settings.pomodoro) return;
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    const t = i18n.t.bind(i18n);
    const zone = deviceTimeZone();
    for (const [index, item] of upcomingTransitions(session).entries()) {
      if (item.at <= Date.now()) continue;
      const silent = isQuiet(item.at, settings, zone);
      await Notifications.scheduleNotificationAsync({
        identifier: `${prefix}${index}`,
        content: content({
          title: item.ended === 'focus' ? t('focus.alarm.focusDone') : t('focus.alarm.breakDone'),
          body: item.nextStarts ? t(`focus.alarm.started.${item.next}`) : t(`focus.alarm.ready.${item.next}`),
          silent, data: { url: 'lifetracker://focus', kind: 'pomodoro' },
        }),
        trigger: dateTrigger(item.at, silent ? channels.quiet : channels.timer),
      });
    }
  } catch {
    // Notifications unavailable (e.g. permissions revoked): the in-app alerts still work.
  }
}
