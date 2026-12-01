import { AlertTriangle, CheckCircle2, CloudOff, type LucideIcon, RefreshCw } from 'lucide-react-native';
import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, Pressable, View, type DimensionValue } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FullWindowOverlay } from 'react-native-screens';
import { create } from 'zustand';
import { useTheme } from '@/theme/ThemeProvider';
import { errorMessage } from '@/utils/errors';
import { AppButton } from './AppButton';
import { AppText } from './AppText';

export function AppEmptyState({ icon: Icon, title, message, action, compact }: {
  icon: LucideIcon; title: string; message?: string; action?: ReactNode; compact?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: compact ? 20 : 40, paddingHorizontal: 24, gap: 10 }}>
      <View style={{ width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceSecondary }}>
        <Icon size={24} color={colors.textSecondary} strokeWidth={1.8} />
      </View>
      <AppText variant="headline" align="center">{title}</AppText>
      {message ? <AppText variant="subhead" tone="secondary" align="center" style={{ maxWidth: 320 }}>{message}</AppText> : null}
      {action ? <View style={{ marginTop: 6 }}>{action}</View> : null}
    </View>
  );
}

export function AppErrorState({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View accessibilityRole="alert" style={{ alignItems: 'center', paddingVertical: compact ? 16 : 36, paddingHorizontal: 24, gap: 10 }}>
      <AlertTriangle size={26} color={colors.warning} />
      <AppText variant="subhead" tone="secondary" align="center">{errorMessage(error, t)}</AppText>
      {onRetry ? <AppButton label={t('common.retry')} icon={RefreshCw} variant="secondary" size="sm" onPress={onRetry} /> : null}
    </View>
  );
}

export function InlineError({ error }: { error: unknown }) {
  const { t } = useTranslation();
  if (!error) return null;
  return <AppText variant="footnote" tone="error" accessibilityRole="alert">{errorMessage(error, t)}</AppText>;
}

export function AppSkeleton({ width = '100%', height = 16, radius = 6 }: { width?: DimensionValue; height?: number; radius?: number }) {
  const { colors, reduceMotion } = useTheme();
  const opacity = useSharedValue(0.55);
  useEffect(() => {
    if (!reduceMotion) opacity.value = withRepeat(withTiming(1, { duration: 700 }), -1, true);
  }, [opacity, reduceMotion]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View accessibilityElementsHidden style={[{ width, height, borderRadius: radius, backgroundColor: colors.surfaceSecondary }, style]} />;
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <View accessible accessibilityLabel={t('common.loading')} style={{ gap: 14, paddingVertical: 8 }}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          <AppSkeleton width={32} height={32} radius={10} />
          <View style={{ flex: 1, gap: 6 }}>
            <AppSkeleton width={index % 2 ? '55%' : '72%'} height={14} />
            <AppSkeleton width="38%" height={11} />
          </View>
        </View>
      ))}
    </View>
  );
}

export function AppBanner({ icon: Icon = CloudOff, message, tone = 'neutral', action }: {
  icon?: LucideIcon; message: string; tone?: 'neutral' | 'warning' | 'error'; action?: { label: string; onPress: () => void };
}) {
  const { colors, radius } = useTheme();
  const [bg, fg] = tone === 'warning' ? [colors.warningSoft, colors.warning] : tone === 'error' ? [colors.errorSoft, colors.error] : [colors.surfaceSecondary, colors.textSecondary];
  return (
    <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.md, backgroundColor: bg }}>
      <Icon size={16} color={fg} />
      <AppText variant="footnote" color={tone === 'neutral' ? colors.text : fg} style={{ flex: 1 }}>{message}</AppText>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={6} style={{ minHeight: 44, justifyContent: 'center' }}>
          <AppText variant="footnote" weight="semibold" tone="accent">{action.label}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Toasts

type Toast = { id: number; message: string; tone: 'neutral' | 'success' | 'error'; action?: { label: string; onPress: () => void } };
const useToasts = create<{ current: Toast | null }>(() => ({ current: null }));
let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Shows a short message at the top of the screen (clear of tab bars, mini players and screen footers).
 * Errors and messages with an action (e.g. Undo) stay longer, so there is time to read and act on them.
 */
export function showToast(message: string, options: { tone?: Toast['tone']; action?: Toast['action']; durationMs?: number } = {}) {
  const id = ++toastId;
  const tone = options.tone ?? 'neutral';
  useToasts.setState({ current: { id, message, tone, action: options.action } });
  if (toastTimer) clearTimeout(toastTimer);
  const duration = options.durationMs ?? (options.action ? 6000 : tone === 'error' ? 5000 : 3200);
  toastTimer = setTimeout(() => { if (useToasts.getState().current?.id === id) useToasts.setState({ current: null }); }, duration);
}

export const dismissToast = () => useToasts.setState({ current: null });

/**
 * On iOS the host renders in a full-window overlay, so toasts from modal screens (edit forms) show above the modal
 * instead of behind it.
 */
export function ToastHost() {
  const toast = useToasts(state => state.current);
  if (!toast) return null;
  return Platform.OS === 'ios' ? <FullWindowOverlay><ToastView toast={toast} /></FullWindowOverlay> : <ToastView toast={toast} />;
}

function ToastView({ toast }: { toast: Toast }) {
  const { colors, radius, elevation, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  // Inverted surface; the tone shows as an icon and a coloured edge (light status colours read on the dark toast).
  const accent = toast.tone === 'success' ? colors.successSoft : toast.tone === 'error' ? colors.errorSoft : null;
  const Icon = toast.tone === 'success' ? CheckCircle2 : toast.tone === 'error' ? AlertTriangle : null;
  return (
    <Animated.View
      key={toast.id}
      entering={reduceMotion ? undefined : FadeInUp.duration(180)}
      exiting={reduceMotion ? undefined : FadeOutUp.duration(160)}
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 16, right: 16, top: insets.top + 8 }}>
      <View accessibilityLiveRegion="polite" accessibilityRole="alert" style={[{
        flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderRadius: radius.md,
        backgroundColor: colors.text, shadowColor: colors.shadow, borderLeftWidth: accent ? 4 : 0, borderLeftColor: accent ?? 'transparent',
      }, elevation.medium]}>
        {Icon && accent ? <Icon size={18} color={accent} /> : null}
        <AppText variant="subhead" color={colors.background} style={{ flex: 1 }}>{toast.message}</AppText>
        {toast.action ? (
          <Pressable accessibilityRole="button" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}
            onPress={() => { toast.action?.onPress(); useToasts.setState({ current: null }); }}>
            <AppText variant="subhead" weight="bold" color={colors.background}>{toast.action.label}</AppText>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** Native confirmation dialog for destructive actions. */
export function confirmAction(options: { title: string; message?: string; confirmLabel: string; cancelLabel: string; destructive?: boolean; onConfirm: () => void }) {
  Alert.alert(options.title, options.message, [
    { text: options.cancelLabel, style: 'cancel' },
    { text: options.confirmLabel, style: options.destructive === false ? 'default' : 'destructive', onPress: options.onConfirm },
  ]);
}
