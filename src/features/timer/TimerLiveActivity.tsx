import { requireOptionalNativeModule } from 'expo';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';
import type { TimerActivityProps } from '@/widgets/TimerActivity';
import { formatClock } from '@/utils/format';
import { useActivityInfo } from './components';
import { elapsedSeconds, isActive, timerActivity, timerStatus, useTimerStore } from './engine';
import { formatCountdown } from '@/features/focus/components';
import { phaseAfter, phaseElapsedMs, phaseEndsAt, phaseRemainingMs, usePomodoro } from '@/features/focus/pomodoro';

/**
 * Live Activities need the ExpoWidgets native module, which exists only in development/production builds on iOS.
 * In Expo Go and on Android this stays null and the bridge renders nothing.
 */
function loadFactory(): LiveActivityFactory<TimerActivityProps> | null {
  if (Platform.OS !== 'ios' || !requireOptionalNativeModule('ExpoWidgets')) return null;
  try {
    // Loaded lazily so Expo Go never evaluates the widget module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('../../widgets/TimerActivity') as { default: LiveActivityFactory<TimerActivityProps> }).default;
  } catch {
    return null;
  }
}

let factory: LiveActivityFactory<TimerActivityProps> | null | undefined;
const getFactory = () => (factory === undefined ? (factory = loadFactory()) : factory);

/**
 * Mirrors the active timer to an iOS Live Activity (Lock Screen + Dynamic Island). The clock in the activity is a
 * native SwiftUI timer, so it keeps counting while the app is suspended; the app only pushes state changes
 * (start, pause, resume, rename, stop). Ends the activity when the timer stops or the account signs out.
 */
export function TimerLiveActivity() {
  const { t } = useTranslation();
  const snapshot = useTimerStore(state => state.snapshot);
  const active = snapshot && isActive(snapshot) ? snapshot : null;
  // A pomodoro is shown when no timer runs: the clock counts the current phase, the status names the phase.
  const pomodoro = usePomodoro(state => state.session);
  const focus = active ? null : pomodoro;
  const info = useActivityInfo(active ? timerActivity(active) : focus?.activity ?? null);
  const current = useRef<{ timerId: string; activity: LiveActivity<TimerActivityProps> } | null>(null);

  // Adopt an activity left over from a previous launch instead of stacking a second one.
  useEffect(() => {
    const live = getFactory();
    if (!live) return;
    try {
      const [existing, ...extra] = live.getInstances();
      extra.forEach(instance => { void instance.end('immediate').catch(() => undefined); });
      if (existing) current.current = { timerId: '', activity: existing };
    } catch {
      // Live Activities disabled by the user or unsupported OS version.
    }
    return () => {
      void current.current?.activity.end('immediate').catch(() => undefined);
      current.current = null;
    };
  }, []);

  const timerId = active ? (active.kind === 'local' ? active.id : active.timer.id) : focus ? focus.id : null;
  const running = active ? timerStatus(active) === 'Running' : focus?.status === 'running';
  const title = info?.title ?? '';
  // Live Activities change only when the app updates them, so name what follows the current phase.
  const following = focus ? phaseAfter(focus.phase, focus.completedFocus + (focus.phase === 'focus' ? 1 : 0), focus.config) : null;
  const subtitle = focus && following
    ? `${t(`focus.phases.${focus.phase}`)} · ${t('focus.then', { phase: t(`focus.phases.${following}`) })}`
    : info?.subtitle ?? '';
  const focusKey = focus ? `${focus.phaseNumber}:${focus.status}` : '';
  // Project/category color when there is one; otherwise the brand accent, which reads on the black Dynamic Island.
  const color = info?.project || info?.category ? info.color : '#8998FF';

  useEffect(() => {
    const live = getFactory();
    if (!live) return;
    const existing = current.current;
    if ((!active && !focus) || !timerId) {
      if (existing) {
        current.current = null;
        void existing.activity.end('default').catch(() => undefined);
      }
      return;
    }
    const elapsed = active ? elapsedSeconds(active) : phaseElapsedMs(focus!) / 1000;
    const phase = focus ? t(`focus.phases.${focus.phase}`) : '';
    const props: TimerActivityProps = {
      title, subtitle, running, color,
      statusLabel: focus ? (running ? phase : `${phase} · ${focus.status === 'ready' ? t('focus.ready') : t('timer.paused')}`)
        : running ? t('timer.running') : t('timer.paused'),
      effectiveStart: Date.now() - elapsed * 1000,
      pausedLabel: focus ? formatCountdown(phaseRemainingMs(focus) / 1000) : formatClock(elapsed),
      // Pomodoro phases count down to their end on the Lock Screen and in the Dynamic Island.
      ...(focus ? { endsAt: phaseEndsAt(focus) ?? undefined, symbol: focus.phase === 'focus' ? 'brain.head.profile' : 'cup.and.saucer.fill' } : {}),
    };
    try {
      if (existing && (existing.timerId === timerId || existing.timerId === '')) {
        current.current = { timerId, activity: existing.activity };
        void existing.activity.update(props).catch(() => undefined);
      } else {
        if (existing) void existing.activity.end('immediate').catch(() => undefined);
        current.current = { timerId, activity: live.start(props, focus ? 'lifetracker://focus' : 'lifetracker://timer') };
      }
    } catch {
      // The user can turn Live Activities off in Settings; the in-app timer keeps working.
    }
    // `active` changes identity on every timer update; the fields below are what the activity shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timerId, running, title, subtitle, color, t, focusKey, active?.kind === 'server' ? active.timer.version : active?.kind]);

  return null;
}
