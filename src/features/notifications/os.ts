import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import i18n from '@/locales/i18n';

/**
 * One place that configures the OS side of notifications: foreground presentation, action categories and Android
 * channels. Called before anything is scheduled; safe to call repeatedly (re-registers labels after a language change).
 */
let configuredLanguage: string | null = null;

export const channels = { reminders: 'reminders', summaries: 'summaries', timer: 'timer', quiet: 'quiet' } as const;

export async function configureNotifications() {
  const language = i18n.language;
  if (configuredLanguage === language) return;
  configuredLanguage = language;
  const t = i18n.t.bind(i18n);
  Notifications.setNotificationHandler({
    // In the app the user already sees the change; keep the banner for reminders, play sound only when not silent.
    handleNotification: async notification => {
      const silent = notification.request.content.data?.silent === true;
      return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: !silent, shouldSetBadge: false };
    },
  });
  try {
    await Notifications.setNotificationCategoryAsync('activity', [
      { identifier: 'start-timer', buttonTitle: t('notifications.actions.startTimer'), options: { opensAppToForeground: true } },
    ]);
    await Notifications.setNotificationCategoryAsync('timer', [
      { identifier: 'stop-timer', buttonTitle: t('notifications.actions.stopTimer'), options: { opensAppToForeground: true } },
      { identifier: 'keep-going', buttonTitle: t('notifications.actions.keepGoing'), options: { opensAppToForeground: false } },
      { identifier: 'open-timer', buttonTitle: t('notifications.actions.openTimer'), options: { opensAppToForeground: true } },
    ]);
  } catch {
    // Categories are optional: taps still open the app.
  }
  if (Platform.OS === 'android') {
    const importance = AndroidImportance;
    await Promise.all([
      Notifications.setNotificationChannelAsync(channels.reminders, { name: t('notifications.channels.reminders'), importance: importance.HIGH }),
      Notifications.setNotificationChannelAsync(channels.timer, { name: t('notifications.channels.timer'), importance: importance.HIGH }),
      Notifications.setNotificationChannelAsync(channels.summaries, { name: t('notifications.channels.summaries'), importance: importance.DEFAULT }),
      Notifications.setNotificationChannelAsync(channels.quiet, { name: t('notifications.channels.quiet'), importance: importance.LOW, sound: null }),
    ]).catch(() => undefined);
  }
}

export type PermissionState = 'granted' | 'denied' | 'undetermined';

export async function notificationPermission(): Promise<PermissionState> {
  try {
    const status = await Notifications.getPermissionsAsync();
    if (status.granted) return 'granted';
    return status.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'denied';
  }
}

export async function requestNotificationPermission() {
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted || !current.canAskAgain) return current.granted;
    return (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted;
  } catch {
    return false;
  }
}

/** Content for a local notification, silent in quiet hours. */
export function content(input: { title: string; body: string; silent: boolean; data: Record<string, unknown>; category?: string }): Notifications.NotificationContentInput {
  return {
    title: input.title, body: input.body, data: { ...input.data, silent: input.silent },
    sound: input.silent ? false : true,
    interruptionLevel: input.silent ? 'passive' : 'active',
    ...(input.category ? { categoryIdentifier: input.category } : {}),
  };
}

export function dateTrigger(at: number, channelId: string): Notifications.NotificationTriggerInput {
  return { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(at), channelId };
}
