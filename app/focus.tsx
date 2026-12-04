import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { Pause, Play, SkipForward, Square, Timer as TimerIcon, X } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, Pressable, StatusBar, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NightSurface, night } from '@/components/brand/NightSurface';
import { AppButton, AppEmptyState, AppIconButton, AppText, ColorDot } from '@/components/ui';
import { CycleDots, FocusRing, formatCountdown, usePhaseClock, usePhaseColor, usePhaseLabel } from '@/features/focus/components';
import {
  pausePomodoro, resumePomodoro, skipPomodoroPhase, stopPomodoro, usePomodoro, type PomodoroSession,
} from '@/features/focus/pomodoro';
import { LiveDot, TimerClock, useActivityInfo, useTimerCommand } from '@/features/timer/components';
import { isActive, timerActivity, timerStatus, useTimerStore, type TimerSnapshot } from '@/features/timer/engine';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';

/**
 * Focus mode: one full-screen clock and nothing else. Shows the pomodoro when one exists, otherwise the running timer.
 * The screen stays on while it is open. Notifications from other apps are controlled by the system Focus
 * (Do Not Disturb), which apps cannot switch on, so the screen suggests it instead.
 */
export default function FocusMode() {
  useKeepAwake();
  const { t } = useTranslation();
  const router = useRouter();
  const { colors, spacing } = useTheme();
  const session = usePomodoro(state => state.session);
  const snapshot = useTimerStore(state => state.snapshot);
  const timer = snapshot && isActive(snapshot) ? snapshot : null;
  const immersive = !!(session || timer);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // Insets come from the root provider. Inside a full-screen modal some hosts (Expo Go) report zero for the modal's
  // own safe area, which put the header under the status bar / Dynamic Island; keep at least the system bar height.
  const insets = useSafeAreaInsets();
  const top = Math.max(insets.top, Platform.OS === 'ios' ? 54 : StatusBar.currentHeight ?? 24);
  const bottom = Math.max(insets.bottom, 16);

  return (
    // A running clock gets the night surface (both themes): a calm, dark room for focusing.
    <View style={{ flex: 1, backgroundColor: immersive ? night.base : colors.background, paddingTop: top, paddingBottom: bottom }}>
      {immersive ? <StatusBar barStyle="light-content" /> : null}
      {immersive ? <NightSurface glow={colors.primary} glowOpacity={0.28} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: spacing.xl, paddingRight: spacing.md, paddingTop: spacing.sm, minHeight: 56 }}>
        <AppText variant="headline" color={immersive ? night.text : colors.text}>{t('focus.title')}</AppText>
        <AppIconButton icon={X} label={t('focus.exit')} size={22} hitSlop={12} color={immersive ? night.text : colors.text} style={{ backgroundColor: immersive ? night.control : colors.surfaceSecondary }} onPress={close} />
      </View>
      {session ? <PomodoroFocus session={session} onFinished={close} />
        : timer ? <TimerFocus snapshot={timer} onFinished={close} />
          : (
            <View style={{ flex: 1, justifyContent: 'center', padding: spacing.xl }}>
              <AppEmptyState icon={TimerIcon} title={t('focus.emptyTitle')} message={t('focus.emptyBody')}
                action={(
                  <View style={{ gap: 10, alignSelf: 'stretch' }}>
                    <AppButton label={t('focus.startPomodoro')} icon={Play} onPress={() => router.replace('/pomodoro')} />
                    <AppButton label={t('timer.startNew')} variant="secondary" onPress={() => router.replace('/timer/start')} />
                  </View>
                )} />
            </View>
          )}
      {/* A second, always reachable way out, next to the thumb. */}
      <View style={{ paddingHorizontal: spacing.xl, paddingTop: spacing.xs }}>
        {immersive ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('focus.exit')} onPress={close}
            style={({ pressed }) => ({ minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: pressed ? night.control : 'transparent' })}>
            <AppText variant="callout" weight="semibold" color={night.textSecondary}>{t('focus.exit')}</AppText>
          </Pressable>
        ) : <AppButton label={t('focus.exit')} variant="ghost" onPress={close} />}
      </View>
    </View>
  );
}

function useRingSize() {
  const { width, height } = useWindowDimensions();
  return Math.min(320, width - 64, height * 0.42);
}

function PomodoroFocus({ session, onFinished }: { session: PomodoroSession; onFinished: () => void }) {
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const info = useActivityInfo(session.activity);
  const clock = usePhaseClock(session);
  const label = usePhaseLabel();
  const color = usePhaseColor(session.phase);
  const size = useRingSize();
  const running = session.status === 'running';

  const stop = () => {
    Alert.alert(t('focus.stopTitle'), t('focus.stopMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('focus.stopDiscard'), style: 'destructive', onPress: () => { void stopPomodoro(false).then(onFinished); } },
      { text: t('focus.stopSave'), onPress: () => { void stopPomodoro(true).then(onFinished); } },
    ]);
  };

  return (
    <View style={{ flex: 1, justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingBottom: spacing.lg }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 }}>
        <View style={{ alignItems: 'center', gap: 6 }}>
          <AppText variant="title" style={{ color }}>{label(session.phase)}</AppText>
          <CycleDots session={session} color={night.text} />
        </View>
        <FocusRing progress={clock.progress} size={size} color={color}>
          <AppText variant="display" tabular accessibilityRole="timer" color={night.text} style={{ fontSize: size / 4.6, lineHeight: size / 4, letterSpacing: -1 }}>
            {formatCountdown(clock.remaining)}
          </AppText>
          <AppText color={night.textSecondary}>
            {session.status === 'ready' ? t('focus.ready') : running ? t('focus.remaining') : t('timer.paused')}
          </AppText>
        </FocusRing>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '90%' }}>
          {info ? <ColorDot color={info.color} size={10} /> : null}
          <AppText variant="headline" color={night.text} numberOfLines={2} align="center">{info?.title}</AppText>
        </View>
        <AppText variant="footnote" color={night.textTertiary} align="center">
          {t('focus.completedCount', { count: session.completedFocus })}
        </AppText>
      </View>
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 28 }}>
          <AppIconButton icon={Square} label={t('focus.stop')} hitSlop={8} color="#FF7A85" style={{ backgroundColor: night.control }} onPress={stop} />
          <AppButton label={session.status === 'ready' ? t('focus.startPhase', { phase: label(session.phase) }) : running ? t('timer.pause') : t('timer.resume')}
            icon={running ? Pause : Play} size="lg" style={{ minWidth: 160 }}
            onPress={() => { haptics.impact(); void (running ? pausePomodoro() : resumePomodoro()); }} />
          <AppIconButton icon={SkipForward} label={session.phase === 'focus' ? t('focus.skipFocus') : t('focus.skipBreak')} hitSlop={8}
            color={night.text} style={{ backgroundColor: night.control }} onPress={() => { void skipPomodoroPhase(); }} />
        </View>
        <AppText variant="caption" color={night.textTertiary} align="center">{t('focus.dndHint')}</AppText>
      </View>
    </View>
  );
}

function TimerFocus({ snapshot, onFinished }: { snapshot: TimerSnapshot; onFinished: () => void }) {
  const { t } = useTranslation();
  const { colors, spacing } = useTheme();
  const info = useActivityInfo(timerActivity(snapshot));
  const command = useTimerCommand();
  const size = useRingSize();
  const running = timerStatus(snapshot) === 'Running';
  return (
    <View style={{ flex: 1, justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingBottom: spacing.lg }}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20 }}>
        <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: running ? (info?.color ?? colors.primary) : night.border,
          backgroundColor: night.control, alignItems: 'center', justifyContent: 'center', gap: 10,
          shadowColor: info?.color ?? colors.primary, shadowOpacity: running ? 0.6 : 0, shadowRadius: 30, shadowOffset: { width: 0, height: 0 } }}>
          {running ? <LiveDot color="#FF5A66" label={t('timer.running')} />
            : <View accessible accessibilityLabel={t('timer.paused')}><Pause size={18} color="#F2C27A" fill="#F2C27A" /></View>}
          <TimerClock snapshot={snapshot} variant="display" color={running ? night.text : night.textSecondary} style={{ fontSize: size / 5.4, lineHeight: size / 4.6, letterSpacing: -1 }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '90%' }}>
          {info ? <ColorDot color={info.color} size={10} /> : null}
          <AppText variant="headline" color={night.text} numberOfLines={2} align="center">{info?.title}</AppText>
        </View>
      </View>
      <View style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <AppButton label={running ? t('timer.pause') : t('timer.resume')} icon={running ? Pause : Play} variant="secondary" size="lg"
            style={{ flex: 1 }} onPress={() => command(running ? 'pause' : 'resume')} />
          <AppButton label={t('timer.stopAndSave')} icon={Square} size="lg" style={{ flex: 1 }} onPress={() => { command('stop'); onFinished(); }} />
        </View>
        <AppText variant="caption" color={night.textTertiary} align="center">{t('focus.dndHint')}</AppText>
      </View>
    </View>
  );
}
