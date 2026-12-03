import { CalendarDays } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { AppBanner, AppCheckbox, AppEmptyState, AppListGroup, AppListItem, AppScreen, AppSwitch, AppText, ColorDot, SkeletonList } from '@/components/ui';
import { calendarAvailable, requestCalendarPermission } from '@/features/calendar/device';
import { updateCalendarSettings, useCalendarPermission, useCalendarSettings, useDeviceCalendars } from '@/features/calendar/state';
import { PremiumLockCard } from '@/features/premium/components';
import { usePremium } from '@/features/premium/state';
import { useTheme } from '@/theme/ThemeProvider';

/** Premium calendar integration: switch it on, grant access, choose which device calendars the planner shows. */
export default function CalendarSettingsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const premium = usePremium();
  const settings = useCalendarSettings(state => state.settings);
  const permission = useCalendarPermission();
  const granted = permission.data === 'granted';
  const calendars = useDeviceCalendars(premium && settings.enabled && granted);

  if (!premium) {
    return (
      <AppScreen back="back" title={t('calendarSync.title')}>
        <AppText tone="secondary">{t('calendarSync.intro')}</AppText>
        <PremiumLockCard feature="calendar" />
      </AppScreen>
    );
  }
  if (!calendarAvailable() || permission.data === 'unavailable') {
    return <AppScreen back="back" title={t('calendarSync.title')}><AppBanner tone="warning" message={t('calendarSync.unavailable')} /></AppScreen>;
  }

  const enable = async (enabled: boolean) => {
    if (enabled && !granted) {
      const allowed = await requestCalendarPermission();
      await permission.refetch();
      if (!allowed) return;
    }
    await updateCalendarSettings({ enabled });
  };
  const toggleCalendar = (id: string) => {
    const hidden = settings.hidden.includes(id) ? settings.hidden.filter(item => item !== id) : [...settings.hidden, id];
    void updateCalendarSettings({ hidden });
  };
  const groups = new Map<string, NonNullable<typeof calendars.data>>();
  for (const calendar of calendars.data ?? []) groups.set(calendar.source, [...(groups.get(calendar.source) ?? []), calendar]);

  return (
    <AppScreen back="back" title={t('calendarSync.title')}>
      {permission.data === 'denied' ? (
        <AppBanner tone="warning" message={t('calendarSync.denied')} action={{ label: t('notifications.openSettings'), onPress: () => { void Linking.openSettings(); } }} />
      ) : null}
      <AppListGroup footer={t('calendarSync.privacy')}>
        <AppListItem icon={CalendarDays} iconColor={colors.primary} title={t('calendarSync.show')} subtitle={t('calendarSync.showHint')} chevron={false}
          trailing={<AppSwitch label={t('calendarSync.show')} value={settings.enabled && granted} disabled={permission.data === 'denied'} onValueChange={value => { void enable(value); }} />} />
      </AppListGroup>

      {settings.enabled && granted ? (
        calendars.isPending ? <SkeletonList rows={3} /> : !calendars.data?.length ? (
          <AppEmptyState icon={CalendarDays} title={t('calendarSync.none')} message={t('calendarSync.noneBody')} compact />
        ) : [...groups.entries()].map(([source, list]) => (
          <AppListGroup key={source} header={source || t('calendarSync.calendars')}>
            {list.map(calendar => {
              const shown = !settings.hidden.includes(calendar.id);
              return (
                <AppListItem key={calendar.id} title={calendar.title} chevron={false} onPress={() => toggleCalendar(calendar.id)}
                  leading={<View style={{ width: 30, alignItems: 'center' }}><ColorDot color={calendar.color ?? colors.primary} size={12} /></View>}
                  trailing={<AppCheckbox checked={shown} label={calendar.title} color={calendar.color ?? colors.primary} onPress={() => toggleCalendar(calendar.id)} />} />
              );
            })}
          </AppListGroup>
        ))
      ) : null}
    </AppScreen>
  );
}
