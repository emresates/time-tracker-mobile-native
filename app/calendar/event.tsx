import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarDays, CalendarPlus, ExternalLink, MapPin, Play, PlusCircle } from 'lucide-react-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppBanner, AppButton, AppScreen, AppText, showToast } from '@/components/ui';
import { openDeviceEvent } from '@/features/calendar/device';
import { isHappening } from '@/features/calendar/events';
import { useStartTimer } from '@/features/timer/components';
import { useTheme } from '@/theme/ThemeProvider';
import { dayKey } from '@/utils/dates';
import { errorMessage } from '@/utils/errors';
import { formatDate, formatDuration, formatTime } from '@/utils/format';

/**
 * A device calendar event opened from the planner: turn it into a time entry, copy it into the planner, start the
 * timer while it is happening, or open it in the calendar app. The event itself is never changed.
 */
export default function CalendarEventScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, radius } = useTheme();
  const startTimer = useStartTimer();
  const params = useLocalSearchParams<{ id?: string; title?: string; start?: string; end?: string; allDay?: string; location?: string; color?: string }>();
  const title = params.title || t('calendarSync.untitled');
  const start = Number(params.start);
  const end = Number(params.end);
  const allDay = params.allDay === '1';
  const color = params.color || colors.primary;
  const [now] = useState(() => Date.now());
  if (!params.id || !Number.isFinite(start) || !Number.isFinite(end)) {
    return <AppScreen back="close" title={t('calendarSync.event')}><AppBanner tone="warning" message={t('calendarSync.missing')} /></AppScreen>;
  }
  const happening = isHappening({ start, end, allDay }, now);
  const started = start <= now;
  // A past or ongoing event becomes the time actually spent so far.
  const entryEnd = Math.min(end, now);
  const startDay = new Date(start);
  const minute = startDay.getHours() * 60 + startDay.getMinutes();

  const addEntry = () => router.replace({
    pathname: '/entries/edit', params: { start: String(start), end: String(entryEnd), description: title },
  });
  const copyToPlanner = () => router.replace({
    pathname: '/planner/edit', params: { date: dayKey(startDay), minute: String(Math.floor(minute / 15) * 15), duration: String(Math.round((end - start) / 60_000)), title },
  });
  const timer = () => {
    void startTimer({ description: title, projectId: null, categoryId: null }).then(() => router.replace('/timer'));
  };
  const open = () => { openDeviceEvent(params.id!, start).catch(error => showToast(errorMessage(error, t), { tone: 'error' })); };

  // Events over several days show the end date too (all-day ends are exclusive: the last day is the one before).
  const lastDay = allDay ? end - 1 : end;
  const sameDay = dayKey(new Date(start)) === dayKey(new Date(lastDay));
  const when = allDay
    ? `${sameDay ? formatDate(start, 'long') : `${formatDate(start, 'long')} – ${formatDate(lastDay, 'long')}`} · ${t('calendarSync.allDay')}`
    : sameDay ? `${formatDate(start, 'long')} · ${formatTime(start)} – ${formatTime(end)}`
      : `${formatDate(start, 'long')} ${formatTime(start)} – ${formatDate(end, 'long')} ${formatTime(end)}`;

  return (
    <AppScreen back="close" title={t('calendarSync.event')}>
      <View style={{ padding: 16, gap: 8, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: color, backgroundColor: colors.surface }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <CalendarDays size={18} color={color} />
          <AppText variant="title" style={{ flex: 1 }}>{title}</AppText>
        </View>
        <AppText tone="secondary">{when}</AppText>
        {!allDay ? <AppText variant="footnote" tone="tertiary">{formatDuration((end - start) / 1000)}</AppText> : null}
        {params.location ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MapPin size={14} color={colors.textSecondary} />
            <AppText variant="footnote" tone="secondary" style={{ flex: 1 }}>{params.location}</AppText>
          </View>
        ) : null}
      </View>

      {happening ? <AppButton label={t('calendarSync.startTimer')} icon={Play} onPress={timer} /> : null}
      {!allDay ? (
        <View style={{ gap: 6 }}>
          <AppButton label={t('calendarSync.addEntry')} icon={PlusCircle} variant={happening ? 'secondary' : 'primary'} disabled={!started} onPress={addEntry} />
          <AppText variant="caption" tone="tertiary">
            {!started ? t('calendarSync.addEntryLater') : end > now ? t('calendarSync.addEntrySoFar') : t('calendarSync.addEntryHint')}
          </AppText>
        </View>
      ) : null}
      {!allDay ? <AppButton label={t('calendarSync.copyToPlanner')} icon={CalendarPlus} variant="secondary" onPress={copyToPlanner} /> : null}
      <AppButton label={t('calendarSync.openInCalendar')} icon={ExternalLink} variant="ghost" onPress={open} />
    </AppScreen>
  );
}
