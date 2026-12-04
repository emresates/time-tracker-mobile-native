import { useRouter } from 'expo-router';
import { ArrowLeftRight, Maximize2, Pause, Play, Square, Timer as TimerIcon } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppBadge, AppBanner, AppButton, AppIconButton, AppText } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { formatTime } from '@/utils/format';
import { SpotlightTarget } from '@/features/help/spotlight';
import { PomodoroCard } from '@/features/focus/components';
import { usePomodoro } from '@/features/focus/pomodoro';
import { LiveDot, TimerClock, useActivityInfo, useTimerCommand } from './components';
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <SpotlightTarget id="today.timer" style={{ flex: 1 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('timer.startNew')} onPress={() => router.push('/timer/start')}
            style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.lg,
              borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Play size={15} color={colors.onPrimary} fill={colors.onPrimary} />
            </View>
            <AppText variant="headline" style={{ flex: 1 }} numberOfLines={1}>{t('timer.startNew')}</AppText>
          </Pressable>
          </SpotlightTarget>
          <SpotlightTarget id="today.pomodoro" style={{ alignSelf: 'stretch' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('focus.startPomodoro')} accessibilityHint={t('focus.cardHint')} onPress={() => router.push('/pomodoro')}
            style={({ pressed }) => ({ width: 54, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg,
              borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
            <TimerIcon size={20} color={colors.primary} />
          </Pressable>
          </SpotlightTarget>
        </View>
      </View>
    );
  }

  const running = timerStatus(active) === 'Running';
  return (
    <View style={{ gap: 10 }}>
      {foreignBanner}
      <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' }}>
        <View style={{ height: 3, backgroundColor: running ? info.color : colors.border }} />
        <Pressable accessibilityRole="button" accessibilityLabel={t('timer.open')} onPress={() => router.push('/timer')} style={{ padding: 14, gap: 4 }}>
          {/* Clock with the recording mark (or a pause mark); the start time balances the row on the right. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <TimerClock snapshot={active} variant="largeTitle" />
            {running ? <LiveDot color={colors.error} label={t('timer.running')} /> : (
              <View accessible accessibilityLabel={t('timer.paused')} style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
                <Pause size={16} color={colors.warning} fill={colors.warning} />
              </View>
            )}
            <View style={{ flex: 1 }} />
            <View style={{ alignItems: 'flex-end' }}>
              <AppText variant="caption" tone="tertiary">{t('timer.started')}</AppText>
              <AppText variant="headline" tone="secondary">{formatTime(timerStartedAt(active))}</AppText>
            </View>
          </View>
          {/* A timer started offline stays on this device (the server can't backdate a start) and is saved when stopped. */}
          {active.kind === 'local' || outbox ? <View style={{ flexDirection: 'row' }}><AppBadge label={t(outbox ? 'timer.offlinePending' : 'timer.localOnly')} /></View> : null}
          <AppText variant="headline" numberOfLines={1}>{info.title}</AppText>
          {info.subtitle ? <AppText variant="footnote" tone="secondary" numberOfLines={1}>{info.subtitle}</AppText> : null}
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 14 }}>
          <AppButton label={running ? t('timer.pause') : t('timer.resume')} icon={running ? Pause : Play} variant="secondary"
            onPress={() => command(running ? 'pause' : 'resume')} style={{ flex: 1 }} />
          <AppButton label={t('timer.stop')} icon={Square} variant="destructive" onPress={() => command('stop')} style={{ flex: 1 }} />
          <AppIconButton icon={ArrowLeftRight} label={t('timer.switch')} variant="tinted" onPress={() => router.push('/timer/start')} />
          <AppIconButton icon={Maximize2} label={t('timer.open')} variant="tinted" onPress={() => router.push('/timer')} />
        </View>
      </View>
    </View>
  );
}

