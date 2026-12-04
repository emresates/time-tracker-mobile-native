import { useRouter } from 'expo-router';
import { Maximize2, Pause, Play, Square } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Animated, Easing, Pressable, View } from 'react-native';
import { AppIconButton, AppText, ColorDot, showToast, type AppTextProps } from '@/components/ui';
import { useCategories, useProjects, useTasks } from '@/features/data/hooks';
import type { Activity } from '@/services/api/contracts';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { formatClock } from '@/utils/format';
import { stopPomodoro, usePomodoro } from '@/features/focus/pomodoro';
import {
  elapsedSeconds, isActive, startTimer, switchActivity, TimerActiveError, timerActivity, timerCommand, timerStatus,
  useTimerStore, type TimerSnapshot,
} from './engine';

// One shared 1 s ticker. Only components that render elapsed time subscribe, so the rest of the app never re-renders
// per second. The value is derived from wall-clock timestamps, never accumulated, so a throttled JS thread cannot drift.
const tickListeners = new Set<() => void>();
let ticker: ReturnType<typeof setInterval> | undefined;
function subscribeTick(listener: () => void) {
  tickListeners.add(listener);
  ticker ??= setInterval(() => tickListeners.forEach(notify => notify()), 1000);
  return () => {
    tickListeners.delete(listener);
    if (!tickListeners.size && ticker) { clearInterval(ticker); ticker = undefined; }
  };
}
const subscribeNever = () => () => undefined;
const currentSecond = () => Math.floor(Date.now() / 1000);

/** Current second, re-rendering once per second while `active` (shared ticker). */
export function useSecondTick(active: boolean) {
  return useSyncExternalStore(active ? subscribeTick : subscribeNever, currentSecond);
}

export function useElapsed(snapshot: TimerSnapshot | null) {
  const running = !!snapshot && isActive(snapshot) && timerStatus(snapshot) === 'Running';
  const second = useSyncExternalStore(running ? subscribeTick : subscribeNever, currentSecond);
  // Paused timers ignore `now`; running ones advance with the shared tick.
  return snapshot ? elapsedSeconds(snapshot, second * 1000) : 0;
}

export function TimerClock({ snapshot, ...props }: { snapshot: TimerSnapshot } & AppTextProps) {
  const seconds = useElapsed(snapshot);
  return <AppText tabular accessibilityRole="timer" {...props}>{formatClock(seconds)}</AppText>;
}

/** Resolves the readable name and color of an activity from local projects, tasks and categories. */
export function useActivityInfo(activity: Activity | null) {
  const projects = useProjects();
  const tasks = useTasks();
  const categories = useCategories();
  const theme = useTheme();
  const { t } = useTranslation();
  return useMemo(() => {
    if (!activity) return null;
    const project = projects.data?.find(item => item.id === activity.projectId);
    const task = tasks.data?.find(item => item.id === activity.projectTaskId);
    const category = categories.data?.find(item => item.id === activity.categoryId);
    const title = activity.description?.trim() || task?.data.title || project?.data.name || category?.data.name || t('timer.untitled');
    const subtitle = [project?.data.name, task?.data.title, category?.data.name].filter(name => name && name !== title).join(' · ');
    const color = project ? theme.entityColor(project.data.color) : category ? theme.entityColor(category.data.color) : theme.colors.textTertiary;
    return { title, subtitle, color, project, task, category };
  }, [activity, projects.data, tasks.data, categories.data, theme, t]);
}

/**
 * Starts a timer, asking what to do when one is already active:
 * stop it and start the new one, keep the current one, or cancel.
 */
export function useStartTimer() {
  const { t } = useTranslation();
  return useCallback(async (activity: Activity) => {
    if (usePomodoro.getState().session) {
      // One clock at a time: a pomodoro already records this time.
      const stop = await new Promise<boolean>(resolve => {
        Alert.alert(t('focus.activeTitle'), t('focus.activeTimerMessage'), [
          { text: t('focus.stopAndStartTimer'), onPress: () => resolve(true) },
          { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        ]);
      });
      if (!stop) return false;
      await stopPomodoro(true);
    }
    try {
      await startTimer(activity);
      return true;
    } catch (error) {
      if (!(error instanceof TimerActiveError)) { showToast(errorMessage(error, t), { tone: 'error' }); return false; }
      return new Promise<boolean>(resolve => {
        Alert.alert(t('timer.activeTitle'), t('timer.activeMessage'), [
          { text: t('timer.stopAndStart'), onPress: () => { switchActivity(activity).then(() => resolve(true), err => { showToast(errorMessage(err, t), { tone: 'error' }); resolve(false); }); } },
          { text: t('timer.continueCurrent'), onPress: () => resolve(false) },
          { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        ]);
      });
    }
  }, [t]);
}

export function useTimerCommand() {
  const { t } = useTranslation();
  return useCallback((action: 'pause' | 'resume' | 'stop' | 'cancel') => {
    const run = () => timerCommand(action).then(() => {
      if (action === 'stop') showToast(t('timer.saved'), { tone: 'success' });
    }, error => showToast(errorMessage(error, t), { tone: 'error' }));
    if (action === 'cancel') {
      Alert.alert(t('timer.cancelTitle'), t('timer.cancelMessage'), [
        { text: t('common.keep'), style: 'cancel' },
        { text: t('timer.discard'), style: 'destructive', onPress: () => { void run(); } },
      ]);
      return;
    }
    void run();
  }, [t]);
}

/** Global strip shown above the tab bar whenever a timer is active. */
export function MiniTimer() {
  const snapshot = useTimerStore(state => state.snapshot);
  const pendingCommands = useTimerStore(state => state.outbox.length);
  const router = useRouter();
  const command = useTimerCommand();
  const { colors, radius, elevation } = useTheme();
  const { t } = useTranslation();
  const info = useActivityInfo(snapshot && isActive(snapshot) ? timerActivity(snapshot) : null);
  if (!snapshot || !isActive(snapshot) || !info) return null;
  const running = timerStatus(snapshot) === 'Running';
  return (
    <View style={[{
      marginHorizontal: 12, marginBottom: 8, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1,
      borderColor: colors.border, shadowColor: colors.shadow, flexDirection: 'row', alignItems: 'center', paddingLeft: 14, paddingRight: 4, minHeight: 56,
    }, elevation.medium]}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('timer.open')} accessibilityHint={info.title}
        onPress={() => router.push('/timer')} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}>
        <ColorDot color={running ? info.color : colors.textTertiary} size={10} />
        <View style={{ flex: 1 }}>
          <AppText variant="subhead" weight="semibold" numberOfLines={1}>{info.title}</AppText>
          {/* Running is shown by the pulsing dot; the line names the project / category instead. */}
          {(() => {
            const line = pendingCommands ? t('timer.offlinePending') : snapshot.kind === 'local' ? t('timer.localOnly') : running ? info.subtitle : t('timer.paused');
            return line ? <AppText variant="caption" tone="secondary" numberOfLines={1}>{line}</AppText> : null;
          })()}
        </View>
        {running ? <LiveDot color={colors.error} label={t('timer.running')} size={16} /> : null}
        <TimerClock snapshot={snapshot} variant="headline" />
      </Pressable>
      <AppIconButton icon={running ? Pause : Play} label={running ? t('timer.pause') : t('timer.resume')} onPress={() => command(running ? 'pause' : 'resume')} />
      <AppIconButton icon={Square} label={t('timer.stop')} color={colors.error} onPress={() => command('stop')} />
      <AppIconButton icon={Maximize2} label={t('timer.open')} size={17} onPress={() => router.push('/timer')} />
    </View>
  );
}

/** Recording mark: a red dot with a soft pulse (static when Reduce Motion is on). */
export function LiveDot({ color, label, size = 22 }: { color: string; label: string; size?: number }) {
  const { reduceMotion } = useTheme();
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, easing: Easing.out(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => { loop.stop(); pulse.setValue(0); };
  }, [pulse, reduceMotion]);
  return (
    <View accessible accessibilityLabel={label} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {reduceMotion ? null : (
        <Animated.View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, backgroundColor: color,
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
          transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) }] }} />
      )}
      <View style={{ width: size * 0.45, height: size * 0.45, borderRadius: size, backgroundColor: color }} />
    </View>
  );
}
