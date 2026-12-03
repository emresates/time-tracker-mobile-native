import * as Notifications from 'expo-notifications';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, View } from 'react-native';
import {
  AppBanner, AppButton, AppChip, AppDateTimeField, AppListGroup, AppListItem, AppScreen, AppSegmentedControl, AppSelect, AppSwitch,
  AppText, showToast,
} from '@/components/ui';
import { TourHint } from '@/features/help/components';
import { useProfile } from '@/features/data/hooks';
import { content, dateTrigger, channels, notificationPermission, requestNotificationPermission } from '@/features/notifications/os';
import { refreshNotifications } from '@/features/notifications/NotificationDriver';
import { PLAN_PREFIX } from '@/features/notifications/scheduler';
import {
  reminderMinuteOptions, timerReminderHourOptions, updateNotificationSettings, useNotificationSettings, type NotificationSettings,
} from '@/features/notifications/settings';
import { deviceTimeZone, isValidTimeZone } from '@/features/notifications/zone';
import { MISSED_START_MINUTES } from '@/features/notifications/plan';
import { ProBadge } from '@/features/premium/components';
import { usePremiumGate } from '@/features/premium/gate';
import { usePremium } from '@/features/premium/state';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDate } from '@/utils/format';

const toDate = (minute: number) => { const date = new Date(); date.setHours(Math.floor(minute / 60), minute % 60, 0, 0); return date; };
const toMinute = (date: Date) => date.getHours() * 60 + date.getMinutes();
/** Localized weekday name; 2024-01-07 is a Sunday. */
const weekdayName = (day: number) => formatDate(new Date(2024, 0, 7 + day), 'weekday');

function SwitchRow({ title, value, onChange, disabled }: { title: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return <AppListItem title={title} chevron={false} disabled={disabled} trailing={<AppSwitch label={title} value={value} onValueChange={onChange} disabled={disabled} />} />;
}

function Indented({ children }: { children: ReactNode }) {
  const { spacing } = useTheme();
  return <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: 8 }}>{children}</View>;
}

export default function NotificationSettingsScreen() {
  const { t } = useTranslation();
  const client = useQueryClient();
  const settings = useNotificationSettings(state => state.settings);
  const profile = useProfile();
  const set = (patch: Partial<NotificationSettings>) => { void updateNotificationSettings(patch).then(() => client.invalidateQueries({ queryKey: ['notifications'] })); };
  const off = !settings.enabled;
  const premium = usePremium();
  const gate = usePremiumGate();

  const permission = useQuery({ queryKey: ['notifications', 'permission'], queryFn: notificationPermission });
  useEffect(() => {
    // Returning from system settings may have changed the permission.
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void permission.refetch(); });
    return () => subscription.remove();
  }, [permission]);
  const scheduled = useQuery({
    queryKey: ['notifications', 'scheduled', settings],
    queryFn: async () => {
      await refreshNotifications();
      return (await Notifications.getAllScheduledNotificationsAsync()).filter(item => item.identifier.startsWith(PLAN_PREFIX)).length;
    },
  });
  const [sending, setSending] = useState(false);

  const accountZone = isValidTimeZone(profile.data?.timeZone) ? profile.data.timeZone : null;
  const zone = settings.timeZone === 'account' && accountZone ? accountZone : deviceTimeZone();

  const sendTest = async () => {
    setSending(true);
    try {
      if (!(await requestNotificationPermission())) { void permission.refetch(); return; }
      await Notifications.scheduleNotificationAsync({
        content: content({ title: t('notifications.testTitle'), body: t('notifications.testBody'), silent: false, data: { url: 'lifetracker://settings/notifications' } }),
        trigger: dateTrigger(Date.now() + 5000, channels.reminders),
      });
      showToast(t('notifications.testSent'), { tone: 'success' });
    } finally {
      setSending(false);
    }
  };

  return (
    <AppScreen back="back" title={t('notifications.title')}>
      <TourHint step="notifications" />
      {permission.data === 'denied' ? (
        <AppBanner tone="warning" message={t('notifications.permissionDenied')} action={{ label: t('notifications.openSettings'), onPress: () => { void Linking.openSettings(); } }} />
      ) : permission.data === 'undetermined' ? (
        <AppBanner message={t('notifications.permissionAsk')} action={{
          label: t('notifications.allow'),
          onPress: () => { void requestNotificationPermission().then(() => { void permission.refetch(); void scheduled.refetch(); }); },
        }} />
      ) : null}

      <AppListGroup footer={t('notifications.masterHint')}>
        <SwitchRow title={t('notifications.master')} value={settings.enabled} onChange={enabled => set({ enabled })} />
      </AppListGroup>

      <AppListGroup header={t('notifications.planner')} footer={t('notifications.plannerHint')}>
        <SwitchRow title={t('notifications.activityReminder')} value={settings.activityReminder} disabled={off} onChange={activityReminder => set({ activityReminder })} />
        {settings.activityReminder || settings.recurring ? (
          <Indented>
            <AppText variant="footnote" weight="semibold" tone="secondary">{t('notifications.reminderLead')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {reminderMinuteOptions.map(minutes => (
                <AppChip key={minutes} selected={settings.reminderMinutes === minutes} onPress={() => set({ reminderMinutes: minutes })}
                  label={minutes === 0 ? t('notifications.atStart') : t('notifications.minutesBefore', { count: minutes })} />
              ))}
            </View>
          </Indented>
        ) : null}
        <SwitchRow title={t('notifications.activityStart')} value={settings.activityStart} disabled={off} onChange={activityStart => set({ activityStart })} />
        <SwitchRow title={t('notifications.recurring')} value={settings.recurring} disabled={off} onChange={recurring => set({ recurring })} />
      </AppListGroup>

      <AppListGroup header={t('notifications.smart')} footer={t('notifications.smartHint', { minutes: MISSED_START_MINUTES })}>
        <SwitchRow title={t('notifications.missedStart')} value={settings.missedStart} disabled={off} onChange={missedStart => set({ missedStart })} />
        <SwitchRow title={t('notifications.idleReminder')} value={settings.idleReminder} disabled={off} onChange={idleReminder => set({ idleReminder })} />
        {settings.idleReminder ? (
          <Indented>
            <AppSegmentedControl<'weekdays' | 'all'> value={settings.idleReminderDays} onChange={idleReminderDays => set({ idleReminderDays })} options={[
              { value: 'weekdays', label: t('notifications.idleDays.weekdays') }, { value: 'all', label: t('notifications.idleDays.all') },
            ]} />
            <AppDateTimeField label={t('notifications.at')} mode="time" value={toDate(settings.idleReminderMinute)} onChange={date => set({ idleReminderMinute: toMinute(date) })} />
          </Indented>
        ) : null}
        <AppListItem title={t('notifications.goalReminder')} chevron={false} disabled={off}
          subtitle={premium ? undefined : t('notifications.goalReminderHint')}
          trailing={premium ? <AppSwitch label={t('notifications.goalReminder')} value={settings.goalReminder} disabled={off} onValueChange={goalReminder => set({ goalReminder })} /> : <ProBadge />}
          onPress={premium ? undefined : () => { gate('goals'); }} />
        {premium && settings.goalReminder ? (
          <Indented>
            <AppDateTimeField label={t('notifications.at')} mode="time" value={toDate(settings.goalReminderMinute)} onChange={date => set({ goalReminderMinute: toMinute(date) })} />
          </Indented>
        ) : null}
      </AppListGroup>

      <AppListGroup header={t('notifications.timer')}>
        <SwitchRow title={t('notifications.timerReminder')} value={settings.timerReminder} disabled={off} onChange={timerReminder => set({ timerReminder })} />
        {settings.timerReminder ? (
          <Indented>
            <AppText variant="footnote" weight="semibold" tone="secondary">{t('notifications.timerAfter')}</AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {timerReminderHourOptions.map(hours => (
                <AppChip key={hours} selected={settings.timerReminderHours === hours} onPress={() => set({ timerReminderHours: hours })}
                  label={t('notifications.hours', { count: hours })} />
              ))}
            </View>
          </Indented>
        ) : null}
        <SwitchRow title={t('notifications.pomodoro')} value={settings.pomodoro} disabled={off} onChange={pomodoro => set({ pomodoro })} />
      </AppListGroup>

      <AppListGroup header={t('notifications.summaries')} footer={t('notifications.summariesHint')}>
        <SwitchRow title={t('notifications.dailyPlan')} value={settings.dailyPlan} disabled={off} onChange={dailyPlan => set({ dailyPlan })} />
        {settings.dailyPlan ? (
          <Indented>
            <AppDateTimeField label={t('notifications.at')} mode="time" value={toDate(settings.dailyPlanMinute)} onChange={date => set({ dailyPlanMinute: toMinute(date) })} />
          </Indented>
        ) : null}
        <SwitchRow title={t('notifications.dailySummary')} value={settings.dailySummary} disabled={off} onChange={dailySummary => set({ dailySummary })} />
        {settings.dailySummary ? (
          <Indented>
            <AppDateTimeField label={t('notifications.at')} mode="time" value={toDate(settings.dailySummaryMinute)} onChange={date => set({ dailySummaryMinute: toMinute(date) })} />
          </Indented>
        ) : null}
        <SwitchRow title={t('notifications.weeklySummary')} value={settings.weeklySummary} disabled={off} onChange={weeklySummary => set({ weeklySummary })} />
        {settings.weeklySummary ? (
          <Indented>
            <AppSelect label={t('notifications.day')} value={String(settings.weeklySummaryDay)} onChange={value => set({ weeklySummaryDay: Number(value ?? 0) })}
              options={[1, 2, 3, 4, 5, 6, 0].map(day => ({ value: String(day), label: weekdayName(day) }))} />
            <AppDateTimeField label={t('notifications.at')} mode="time" value={toDate(settings.weeklySummaryMinute)} onChange={date => set({ weeklySummaryMinute: toMinute(date) })} />
          </Indented>
        ) : null}
      </AppListGroup>

      <AppListGroup header={t('notifications.quiet')} footer={t('notifications.quietHint')}>
        <SwitchRow title={t('notifications.quietSwitch')} value={settings.quietHours} disabled={off} onChange={quietHours => set({ quietHours })} />
        {settings.quietHours ? (
          <Indented>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <AppDateTimeField label={t('notifications.from')} mode="time" value={toDate(settings.quietStart)} onChange={date => set({ quietStart: toMinute(date) })} />
              <AppDateTimeField label={t('notifications.until')} mode="time" value={toDate(settings.quietEnd)} onChange={date => set({ quietEnd: toMinute(date) })} />
            </View>
          </Indented>
        ) : null}
      </AppListGroup>

      <AppListGroup header={t('notifications.timeZone')} footer={t('notifications.zoneHint', { zone })}>
        <Indented>
          <View style={{ paddingTop: 12 }}>
            <AppSegmentedControl<'device' | 'account'> value={settings.timeZone} onChange={timeZone => set({ timeZone })} options={[
              { value: 'device', label: t('notifications.zoneDevice') },
              ...(accountZone ? [{ value: 'account' as const, label: t('notifications.zoneAccount') }] : []),
            ]} />
          </View>
        </Indented>
      </AppListGroup>

      <AppListGroup header={t('notifications.later')} footer={t('notifications.laterHint')}>
        <AppListItem title={t('notifications.budget')} value={t('notifications.laterValue')} chevron={false} disabled />
      </AppListGroup>

      <AppListGroup header={t('notifications.status')}>
        <AppListItem icon={BellRing} title={t('notifications.scheduled', { count: scheduled.data ?? 0 })} chevron={false} />
      </AppListGroup>
      <AppButton label={t('notifications.test')} variant="secondary" loading={sending} onPress={() => void sendTest()} />
    </AppScreen>
  );
}
