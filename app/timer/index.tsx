import { useRouter } from 'expo-router';
import { ArrowLeftRight, Focus, Pause, Play, Square, Timer as TimerIcon, Trash2 } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { AppBadge, AppBanner, AppButton, AppEmptyState, AppListGroup, AppListItem, AppScreen, AppText, ColorDot } from '@/components/ui';
import { TourHint } from '@/features/help/components';
import { TimerClock, useActivityInfo, useTimerCommand } from '@/features/timer/components';
import { isActive, timerActivity, timerStartedAt, timerStatus, useTimerStore } from '@/features/timer/engine';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDateTime, formatDuration } from '@/utils/format';

export default function TimerScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { colors } = useTheme();
  const snapshot = useTimerStore(state => state.snapshot);
  const outbox = useTimerStore(state => state.outbox.length);
  const busy = useTimerStore(state => state.busy);
  const command = useTimerCommand();
  const active = snapshot && isActive(snapshot) ? snapshot : null;
  const info = useActivityInfo(active ? timerActivity(active) : null);

  if (!active || !info) {
    return (
      <AppScreen back="close" title={t('timer.title')}>
        <AppEmptyState icon={TimerIcon} title={t('timer.noneTitle')} message={t('timer.noneBody')}
          action={<AppButton label={t('timer.startNew')} icon={Play} onPress={() => router.replace('/timer/start')} />} />
      </AppScreen>
    );
  }

  const running = timerStatus(active) === 'Running';
  const activity = timerActivity(active);
  const pauses = active.kind === 'local' ? Math.max(0, active.segments.length - 1) : null;
  return (
    <AppScreen back="close" title={t('timer.title')}
      footer={(
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <AppButton label={running ? t('timer.pause') : t('timer.resume')} icon={running ? Pause : Play} variant="secondary" size="lg"
              disabled={busy} onPress={() => command(running ? 'pause' : 'resume')} style={{ flex: 1 }} />
            <AppButton label={t('timer.stopAndSave')} icon={Square} size="lg" disabled={busy}
              onPress={() => { command('stop'); router.back(); }} style={{ flex: 1 }} />
          </View>
          <AppButton label={t('timer.switch')} icon={ArrowLeftRight} variant="secondary" onPress={() => router.push('/timer/start')} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <AppButton label={t('focus.title')} icon={Focus} variant="ghost" onPress={() => router.replace('/focus')} style={{ flex: 1 }} />
            <AppButton label={t('timer.discard')} icon={Trash2} variant="ghost" onPress={() => command('cancel')} style={{ flex: 1 }} />
          </View>
        </View>
      )}>
      <TourHint step="timer" text={t('help.tour.timerStop')} />
      <View style={{ alignItems: 'center', gap: 12, paddingVertical: 36 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <AppBadge label={running ? t('timer.running') : t('timer.paused')} tone={running ? 'success' : 'warning'} />
          {active.kind === 'local' || outbox ? <AppBadge label={t(outbox ? 'timer.offlinePending' : 'timer.localOnly')} /> : null}
        </View>
        <TimerClock snapshot={active} variant="display" style={{ fontSize: 64, lineHeight: 72, letterSpacing: -2 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20 }}>
          <ColorDot color={info.color} size={10} />
          <AppText variant="title" numberOfLines={2} align="center">{info.title}</AppText>
        </View>
        {info.subtitle ? <AppText tone="secondary" align="center">{info.subtitle}</AppText> : null}
      </View>
      {active.kind === 'local' ? <AppBanner message={t('timer.localExplanation')} /> : null}
      {outbox ? <AppBanner tone="warning" message={t('timer.outboxExplanation')} /> : null}
      <AppListGroup header={t('timer.session')}>
        <AppListItem title={t('timer.started')} value={formatDateTime(timerStartedAt(active))} />
        {info.project ? <AppListItem title={t('fields.project')} value={info.project.data.name} /> : null}
        {info.task ? <AppListItem title={t('fields.task')} value={info.task.data.title} /> : null}
        {info.category ? <AppListItem title={t('fields.category')} value={info.category.data.name} /> : null}
        {activity.tags?.length ? <AppListItem title={t('fields.tags')} value={activity.tags.join(', ')} /> : null}
        {pauses !== null ? <AppListItem title={t('timer.pauses')} value={String(pauses)} /> : null}
        {active.kind === 'server' && active.timer.status === 'Paused'
          ? <AppListItem title={t('timer.trackedSoFar')} value={formatDuration(active.timer.elapsedSeconds)} /> : null}
      </AppListGroup>
      <AppText variant="footnote" tone="tertiary" style={{ color: colors.textTertiary }}>{t('timer.pausesExcluded')}</AppText>
    </AppScreen>
  );
}
