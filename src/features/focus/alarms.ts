import * as Notifications from 'expo-notifications';
import i18n from '@/locales/i18n';
import type { PomodoroSession } from './pomodoro';
import { upcomingTransitions } from './schedule';

/**
 * Local notifications at pomodoro phase boundaries, scheduled ahead with the OS so they fire while the app is
 * suspended or closed. Rescheduled from scratch on every session change (pause, skip, stop cancel them).
 * In the foreground the app gives its own haptic feedback, so notifications only play their sound there.
 */
const prefix = 'pomodoro-';
let configured = false;

function configure() {
  if (configured) return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

export async function ensureNotificationPermission() {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted || !current.canAskAgain) return current.granted;
    return (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted;
  } catch {
    return false;
  }
}

async function cancelAll() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(scheduled.filter(item => item.identifier.startsWith(prefix))
    .map(item => Notifications.cancelScheduledNotificationAsync(item.identifier)));
}

export async function schedulePomodoroAlarms(session: PomodoroSession | null) {
  try {
    configure();
    await cancelAll();
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    const t = i18n.t.bind(i18n);
    for (const [index, item] of upcomingTransitions(session).entries()) {
      if (item.at <= Date.now()) continue;
      const title = item.ended === 'focus' ? t('focus.alarm.focusDone') : t('focus.alarm.breakDone');
      const body = item.nextStarts ? t(`focus.alarm.started.${item.next}`) : t(`focus.alarm.ready.${item.next}`);
      await Notifications.scheduleNotificationAsync({
        identifier: `${prefix}${index}`,
        content: { title, body, sound: true, data: { url: 'lifetracker://focus' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(item.at) },
      });
    }
  } catch {
    // Notifications unavailable (e.g. permissions revoked): the in-app alerts still work.
  }
}
