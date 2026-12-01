import { useRouter } from 'expo-router';
import { Maximize2, Pause, Play, SkipForward, Timer as TimerIcon } from 'lucide-react-native';
import { useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { AppBadge, AppIconButton, AppText, ColorDot, showToast } from '@/components/ui';
import { useActivityInfo, useSecondTick } from '@/features/timer/components';
import { isActive, timerCommand, useTimerStore } from '@/features/timer/engine';
import type { Activity } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { ensureNotificationPermission } from './alarms';
import {
  pausePomodoro, phaseElapsedMs, phaseLengthMs, phaseRemainingMs, resumePomodoro, skipPomodoroPhase, startPomodoro,
  usePomodoro, type PomodoroConfig, type PomodoroPhase, type PomodoroSession,
} from './pomodoro';

/** "24:59", or "1:29:59" for phases of an hour or more. */
export function formatCountdown(seconds: number) {
  const value = Math.max(0, Math.round(seconds));
  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = String(value % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Remaining and elapsed time of the current phase, re-rendering every second while it runs. */
export function usePhaseClock(session: PomodoroSession | null) {
  const second = useSecondTick(session?.status === 'running');
  if (!session) return { remaining: 0, progress: 0 };
  const now = session.status === 'running' ? Math.max(second * 1000, Date.now() - 999) : Date.now();
  const length = phaseLengthMs(session);
  return { remaining: Math.ceil(phaseRemainingMs(session, now) / 1000), progress: Math.min(1, phaseElapsedMs(session, now) / length) };
}

export function usePhaseColor(phase: PomodoroPhase) {
  const { colors } = useTheme();
  return phase === 'focus' ? colors.primary : phase === 'shortBreak' ? colors.success : colors.warning;
}

/** Circular progress around the clock. */
export function FocusRing({ progress, size, color, children }: { progress: number; size: number; color: string; children?: ReactNode }) {
  const { colors } = useTheme();
  const stroke = Math.max(6, Math.round(size / 28));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={colors.border} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={radius} stroke={color} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`} strokeDashoffset={circumference * (1 - Math.min(1, Math.max(0, progress)))}
          transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {children}
    </View>
  );
}

/** Dots for the focus phases of the current round (a long break closes a round). */
export function CycleDots({ session, color }: { session: PomodoroSession; color: string }) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const every = session.config.longBreakEvery;
  const done = session.completedFocus % every === 0 && session.completedFocus > 0 && session.phase === 'longBreak' ? every : session.completedFocus % every;
  return (
    <View accessible accessibilityLabel={t('focus.roundProgress', { done, total: every })} style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
      {Array.from({ length: every }, (_, index) => (
        <View key={index} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: index < done ? color : 'transparent', borderWidth: 1.5, borderColor: index < done ? color : colors.borderStrong }} />
      ))}
    </View>
  );
}

export function usePhaseLabel() {
  const { t } = useTranslation();
  return useCallback((phase: PomodoroPhase) => t(`focus.phases.${phase}`), [t]);
}

/** Starts a pomodoro; offers to stop a running timer first, and asks for notification permission once. */
export function useStartPomodoro() {
  const { t } = useTranslation();
  return useCallback(async (activity: Activity, config?: PomodoroConfig) => {
    const timer = useTimerStore.getState().snapshot;
    if (timer && isActive(timer)) {
      const stop = await new Promise<boolean>(resolve => {
        Alert.alert(t('timer.activeTitle'), t('focus.activeTimerBeforePomodoro'), [
          { text: t('focus.stopTimerAndStart'), onPress: () => resolve(true) },
          { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        ]);
      });
      if (!stop) return false;
      try { await timerCommand('stop'); } catch (error) { showToast(errorMessage(error, t), { tone: 'error' }); return false; }
    }
    try {
      await startPomodoro(activity, config);
    } catch (error) {
      showToast(errorMessage(error, t), { tone: 'error' });
      return false;
    }
    void ensureNotificationPermission();
    return true;
  }, [t]);
}

/** Pomodoro summary with controls (Today and Track), shown while a session exists. */
export function PomodoroCard() {
  const session = usePomodoro(state => state.session);
  const router = useRouter();
  const { colors, radius } = useTheme();
  const { t } = useTranslation();
  const info = useActivityInfo(session?.activity ?? null);
  const clock = usePhaseClock(session);
  const label = usePhaseLabel();
  const color = usePhaseColor(session?.phase ?? 'focus');
  if (!session || !info) return null;
  const running = session.status === 'running';
  return (
    <View style={{ borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden' }}>
      <View style={{ height: 3, backgroundColor: colors.border }}>
        <View style={{ height: 3, width: `${clock.progress * 100}%`, backgroundColor: color }} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('focus.open')} onPress={() => router.push('/focus')}
        style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <FocusRing progress={clock.progress} size={64} color={color}>
          <TimerIcon size={20} color={color} />
        </FocusRing>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            <AppBadge label={label(session.phase)} tone={session.phase === 'focus' ? 'accent' : session.phase === 'shortBreak' ? 'success' : 'warning'} />
            {session.status !== 'running' ? <AppBadge label={session.status === 'paused' ? t('timer.paused') : t('focus.ready')} /> : null}
          </View>
          <AppText variant="title" tabular accessibilityRole="timer">{formatCountdown(clock.remaining)}</AppText>
          <AppText variant="footnote" tone="secondary" numberOfLines={1}>{info.title}</AppText>
        </View>
        <AppIconButton icon={running ? Pause : Play} label={running ? t('timer.pause') : t('focus.start')} variant="tinted"
          onPress={() => { void (running ? pausePomodoro() : resumePomodoro()); }} />
        <AppIconButton icon={SkipForward} label={t('focus.skip')} onPress={() => { void skipPomodoroPhase(); }} />
      </Pressable>
    </View>
  );
}

/** Strip above the tab bar while a pomodoro runs (the regular timer strip takes precedence). */
export function MiniPomodoro() {
  const session = usePomodoro(state => state.session);
  const router = useRouter();
  const { colors, radius, elevation } = useTheme();
  const { t } = useTranslation();
  const info = useActivityInfo(session?.activity ?? null);
  const clock = usePhaseClock(session);
  const label = usePhaseLabel();
  const color = usePhaseColor(session?.phase ?? 'focus');
  if (!session || !info) return null;
  const running = session.status === 'running';
  return (
    <View style={[{
      marginHorizontal: 12, marginBottom: 8, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1,
      borderColor: colors.border, shadowColor: colors.shadow, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 4, minHeight: 56,
    }, elevation.medium]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('focus.open')} accessibilityHint={info.title}
        onPress={() => router.push('/focus')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
        <ColorDot color={running ? color : colors.textTertiary} size={10} />
        <View style={{ flex: 1 }}>
          <AppText variant="subhead" weight="semibold" numberOfLines={1}>{info.title}</AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            {label(session.phase)} · {running ? t('focus.remaining') : session.status === 'paused' ? t('timer.paused') : t('focus.ready')}
          </AppText>
        </View>
        <AppText variant="headline" tabular accessibilityRole="timer">{formatCountdown(clock.remaining)}</AppText>
      </Pressable>
      <AppIconButton icon={running ? Pause : Play} label={running ? t('timer.pause') : t('focus.start')}
        onPress={() => { void (running ? pausePomodoro() : resumePomodoro()); }} />
      <AppIconButton icon={Maximize2} label={t('focus.open')} size={17} onPress={() => router.push('/focus')} />
    </View>
  );
}
