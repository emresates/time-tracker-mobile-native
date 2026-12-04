import { useRouter } from 'expo-router';
import { ArrowLeftRight, CloudOff, type LucideIcon, Maximize2, Pause, Play, Square, Timer as TimerIcon } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { NightSurface, night } from '@/components/brand/NightSurface';
import { AppBanner, AppText, ColorDot } from '@/components/ui';
import { haptics } from '@/utils/haptics';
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
  const { colors, radius, elevation, scheme } = useTheme();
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
            style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.lg,
              borderWidth: 1, borderColor: night.border, backgroundColor: night.base, opacity: pressed ? 0.9 : 1 }, elevation.low]}>
            <NightSurface glow={colors.primary} glowOpacity={0.35} radius={radius.lg - 1} />
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
              <Play size={15} color="#141A3D" fill="#141A3D" style={{ marginLeft: 2 }} />
            </View>
            <View style={{ flex: 1, gap: 1 }}>
              <AppText variant="callout" weight="semibold" color={night.text} numberOfLines={1}>{t('timer.startNew')}</AppText>
              <AppText variant="caption" color={night.textSecondary} numberOfLines={1}>{t('timer.startHintShort')}</AppText>
            </View>
          </Pressable>
          </SpotlightTarget>
          <SpotlightTarget id="today.pomodoro" style={{ alignSelf: 'stretch' }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('focus.startPomodoro')} accessibilityHint={t('focus.cardHint')} onPress={() => router.push('/pomodoro')}
            style={({ pressed }) => ({ width: 50, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg,
              borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.surfacePressed : colors.surface })}>
            <TimerIcon size={20} color={colors.primaryText} />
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
      {/* Hero card on the brand's night surface (like the widget), glowing in the activity's color while it runs. */}
      <View style={[{ borderRadius: radius.xl, borderWidth: 1, borderColor: night.border, backgroundColor: night.base }, elevation.medium, { shadowColor: running ? info.color : colors.shadow }]}>
        <NightSurface glow={info.color} glowOpacity={running ? 0.5 : 0.18} radius={radius.xl - 1} />
        <Pressable accessibilityRole="button" accessibilityLabel={t('timer.open')} onPress={() => router.push('/timer')} style={{ paddingHorizontal: 18, paddingTop: 18, gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ColorDot color={info.color} size={9} />
            <AppText variant="subhead" weight="semibold" color={night.text} numberOfLines={1} style={{ flex: 1 }}>{info.title}</AppText>
            <AppText variant="caption" color={night.textTertiary}>{t('timer.startedAt', { time: formatTime(timerStartedAt(active)) })}</AppText>
          </View>
          {/* Clock with the recording mark (or a pause mark). */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TimerClock snapshot={active} variant="display" color={running ? night.text : night.textSecondary} />
            {running ? <LiveDot color="#FF5A66" label={t('timer.running')} /> : (
              <View accessible accessibilityLabel={t('timer.paused')} style={{ width: 22, height: 22, alignItems: 'center', justifyContent: 'center' }}>
                <Pause size={16} color={scheme === 'dark' ? colors.warning : '#F2C27A'} fill={scheme === 'dark' ? colors.warning : '#F2C27A'} />
              </View>
            )}
          </View>
          {info.subtitle ? <AppText variant="footnote" color={night.textSecondary} numberOfLines={1}>{info.subtitle}</AppText> : null}
          {/* A timer started offline stays on this device (the server can't backdate a start) and is saved when stopped. */}
          {active.kind === 'local' || outbox ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: night.control }}>
              <CloudOff size={13} color={night.textSecondary} />
              <AppText variant="caption" color={night.textSecondary}>{t(outbox ? 'timer.offlinePending' : 'timer.localOnly')}</AppText>
            </View>
          ) : null}
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 8, padding: 18, paddingTop: 16 }}>
          <HeroButton label={running ? t('timer.pause') : t('timer.resume')} icon={running ? Pause : Play} tone="light"
            onPress={() => command(running ? 'pause' : 'resume')} />
          <HeroButton label={t('timer.stop')} icon={Square} tone="stop" onPress={() => command('stop')} />
          <HeroButton label={t('timer.switch')} icon={ArrowLeftRight} onPress={() => router.push('/timer/start')} />
          <HeroButton label={t('timer.open')} icon={Maximize2} onPress={() => router.push('/timer')} />
        </View>
      </View>
    </View>
  );
}

/** Buttons on the night card: white (main action), red (stop) or translucent icon-only. */
function HeroButton({ label, icon: Icon, tone, onPress }: { label: string; icon: LucideIcon; tone?: 'light' | 'stop'; onPress: () => void }) {
  const { radius } = useTheme();
  const wide = !!tone;
  const fg = tone === 'light' ? '#141A3D' : tone === 'stop' ? '#FFFFFF' : night.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptics.selection(); onPress(); }}
      style={({ pressed }) => ({
        flex: wide ? 1 : undefined, width: wide ? undefined : 46, height: 46, borderRadius: radius.md,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
        backgroundColor: tone === 'light' ? (pressed ? '#DDE2FF' : '#FFFFFF') : tone === 'stop' ? (pressed ? '#D94452' : '#E5505E') : pressed ? night.controlPressed : night.control,
      })}>
      <Icon size={17} color={fg} fill={tone ? fg : 'transparent'} strokeWidth={2.2} />
      {wide ? <AppText variant="callout" weight="semibold" color={fg} numberOfLines={1}>{label}</AppText> : null}
    </Pressable>
  );
}
