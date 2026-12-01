import { Check } from 'lucide-react-native';
import { useEffect, type ReactNode } from 'react';
import { Pressable, ScrollView, Switch, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useTheme } from '@/theme/ThemeProvider';
import { readableOn, touchTarget } from '@/theme/tokens';
import { haptics } from '@/utils/haptics';
import { AppText } from './AppText';

export type SegmentOption<T extends string> = { value: T; label: string };

export function AppSegmentedControl<T extends string>({ options, value, onChange, style }: {
  options: SegmentOption<T>[]; value: T; onChange: (value: T) => void; style?: StyleProp<ViewStyle>;
}) {
  const { colors, radius, elevation } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[{ flexDirection: 'row', padding: 3, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary }, style]}>
      {options.map(option => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={option.label}
            onPress={() => { if (!selected) { haptics.selection(); onChange(option.value); } }}
            style={[{
              flex: 1, minHeight: 40, borderRadius: radius.sm + 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6,
              backgroundColor: selected ? colors.surface : 'transparent', shadowColor: colors.shadow,
            }, selected ? elevation.low : null]}>
            <AppText variant="footnote" weight={selected ? 'semibold' : 'medium'} tone={selected ? 'primary' : 'secondary'} numberOfLines={1}>
              {option.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

export function AppChip({ label, selected = false, onPress, color, icon, accessibilityLabel }: {
  label: string; selected?: boolean; onPress?: () => void; color?: string; icon?: ReactNode; accessibilityLabel?: string;
}) {
  const { colors, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityState={{ selected }}
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={!onPress}
      onPress={() => { haptics.selection(); onPress?.(); }}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, borderRadius: radius.pill,
        borderWidth: 1, borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primarySoft : pressed ? colors.surfacePressed : colors.surface,
      })}>
      {color ? <ColorDot color={color} size={8} /> : null}
      {icon}
      <AppText variant="footnote" weight="semibold" tone={selected ? 'accent' : 'primary'} numberOfLines={1}>{label}</AppText>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
      {children}
    </ScrollView>
  );
}

export function AppSwitch({ value, onValueChange, label, disabled }: { value: boolean; onValueChange: (value: boolean) => void; label: string; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Switch
      accessibilityLabel={label}
      value={value}
      disabled={disabled}
      onValueChange={next => { haptics.selection(); onValueChange(next); }}
      trackColor={{ true: colors.primary, false: colors.borderStrong }}
      thumbColor="#FFFFFF"
      ios_backgroundColor={colors.borderStrong}
    />
  );
}

export function AppCheckbox({ checked, onPress, label, color, size = 24 }: { checked: boolean; onPress: () => void; label: string; color?: string; size?: number }) {
  const { colors } = useTheme();
  const tint = color ?? colors.primary;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={(touchTarget - size) / 2}
      style={{
        width: size, height: size, borderRadius: size / 2, borderWidth: 1.8, alignItems: 'center', justifyContent: 'center',
        borderColor: checked ? tint : colors.borderStrong, backgroundColor: checked ? tint : 'transparent',
      }}>
      {checked ? <Check size={size * 0.62} color={color ? readableOn(tint) : colors.onPrimary} strokeWidth={3} /> : null}
    </Pressable>
  );
}

export function AppRadio({ selected, label, onPress, description }: { selected: boolean; label: string; onPress: () => void; description?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 50, backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText>{label}</AppText>
        {description ? <AppText variant="footnote" tone="secondary">{description}</AppText> : null}
      </View>
      {selected ? <Check size={20} color={colors.primary} strokeWidth={2.6} /> : null}
    </Pressable>
  );
}

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'error';
export function AppBadge({ label, tone = 'neutral' }: { label: string; tone?: BadgeTone }) {
  const { colors, radius } = useTheme();
  const palette = {
    neutral: [colors.surfaceSecondary, colors.textSecondary], accent: [colors.primarySoft, colors.primaryText],
    success: [colors.successSoft, colors.success], warning: [colors.warningSoft, colors.warning], error: [colors.errorSoft, colors.error],
  }[tone];
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.xs + 2, backgroundColor: palette[0], alignSelf: 'flex-start' }}>
      <AppText variant="caption" weight="semibold" color={palette[1]} numberOfLines={1}>{label}</AppText>
    </View>
  );
}

export function AppProgressBar({ progress, color, height = 6, track, label }: { progress: number; color?: string; height?: number; track?: string; label?: string }) {
  const { colors, reduceMotion, duration } = useTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const width = useSharedValue(reduceMotion ? clamped : 0);
  useEffect(() => {
    width.value = reduceMotion ? clamped : withTiming(clamped, { duration: duration.slow });
  }, [clamped, reduceMotion, duration.slow, width]);
  const animated = useAnimatedStyle(() => ({ width: `${width.value * 100}%` }));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={{ height, borderRadius: height / 2, backgroundColor: track ?? colors.surfaceSecondary, overflow: 'hidden' }}>
      <Animated.View style={[{ height: '100%', borderRadius: height / 2, backgroundColor: color ?? colors.primary }, animated]} />
    </View>
  );
}

export function ColorDot({ color, size = 10 }: { color: string; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />;
}

export function AppAvatar({ name, size = 40 }: { name: string; size?: number }) {
  const { colors } = useTheme();
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toLocaleUpperCase() ?? '').join('') || '·';
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft }}>
      <AppText weight="bold" color={colors.primary} style={{ fontSize: size * 0.38, lineHeight: size * 0.46 }}>{initials}</AppText>
    </View>
  );
}
