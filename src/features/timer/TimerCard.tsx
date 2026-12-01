import { useRouter } from 'expo-router';
import { Maximize2, Pause, Play, Square, Timer as TimerIcon } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppBadge, AppBanner, AppButton, AppIconButton, AppText } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { formatTime } from '@/utils/format';
import { PomodoroCard } from '@/features/focus/components';
import { usePomodoro } from '@/features/focus/pomodoro';
import { TimerClock, useActivityInfo, useTimerCommand } from './components';
import { isActive, stopForeignTimer, timerActivity, timerStartedAt, timerStatus, useTimerStore } from './engine';

/** Active timer summary with controls, or a start prompt when idle. */
export function TimerCard() {
  const snapshot = useTimerStore(state => state.snapshot);
  const foreign = useTimerStore(state => state.foreign);
  const outbox = useTimerStore(state => state.outbox.length);
  const router = useRouter();
  const command = useTimerCommand();
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  const active = snapshot && isActive(snapshot) ? snapshot : null;
  const info = useActivityInfo(active ? timerActivity(active) : null);
  const pomodoro = usePomodoro(state => state.session);

  const foreignBanner = foreign ? (
    <AppBanner tone="warning" message={t('timer.foreignRunning')} action={{ label: t('timer.stopThere'), onPress: () => { void stopForeignTimer(); } }} />
  ) : null;

  if ((!active || !info) && pomodoro) {
    return (
      <View style={{ gap: 10 }}>
        {foreignBanner}
        <PomodoroCard />
      </View>
    );
  }

  if (!active || !info) {
    return (
      <View style={{ gap: 10 }}>
        {foreignBanner}
        <Pressable accessibilityRole="button" accessibilityLabel={t('timer.startNew')} onPress={() => router.push('/timer/start')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, borderWidth: 1,
            borderColor: colors.border, borderStyle: 'dashed', backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
          <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Play size={18} color={colors.onPrimary} fill={colors.onPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <AppText variant="headline">{t('timer.startNew')}</AppText>
            <AppText variant="footnote" tone="secondary">{t('timer.startHint')}</AppText>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('focus.startPomodoro')} onPress={() => router.push('/pomodoro')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderRadius: radius.lg,
            borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
          <TimerIcon size={18} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <AppText variant="subhead" weight="semibold">{t('focus.startPomodoro')}</AppText>
            <AppText variant="caption" tone="secondary">{t('focus.cardHint')}</AppText>
          </View>
        </Pressable>
      </View>
    );
  }

  const running = timerStatus(active) === 'Running';
  return (
    <View style={{ gap: 10 }}>
      {foreignBanner}
      <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' }}>
        <View style={{ height: 3, backgroundColor: running ? info.color : colors.border }} />
        <Pressable accessibilityRole="button" accessibilityLabel={t('timer.open')} onPress={() => router.push('/timer')} style={{ padding: 16, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <AppBadge label={running ? t('timer.running') : t('timer.paused')} tone={running ? 'success' : 'warning'} />
            {active.kind === 'local' || outbox ? <AppBadge label={t('timer.offlinePending')} /> : null}
            <View style={{ flex: 1 }} />
            <AppText variant="caption" tone="tertiary">{t('timer.startedAt', { time: formatTime(timerStartedAt(active)) })}</AppText>
          </View>
          <TimerClock snapshot={active} variant="display" />
          <AppText variant="headline" numberOfLines={1}>{info.title}</AppText>
          {info.subtitle ? <AppText variant="footnote" tone="secondary" numberOfLines={1}>{info.subtitle}</AppText> : null}
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 16 }}>
          <AppButton label={running ? t('timer.pause') : t('timer.resume')} icon={running ? Pause : Play} variant="secondary"
            onPress={() => command(running ? 'pause' : 'resume')} style={{ flex: 1 }} />
          <AppButton label={t('timer.stop')} icon={Square} variant="destructive" onPress={() => command('stop')} style={{ flex: 1 }} />
          <AppIconButton icon={Maximize2} label={t('timer.open')} variant="tinted" onPress={() => router.push('/timer')} />
        </View>
      </View>
    </View>
  );
}
