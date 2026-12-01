import type { LucideIcon } from 'lucide-react-native';
import { ActivityIndicator, Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { touchTarget } from '@/theme/tokens';
import { AppText } from './AppText';

type Variant = 'primary' | 'secondary' | 'tinted' | 'ghost' | 'destructive';
type Size = 'sm' | 'md' | 'lg';

export type AppButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  label: string;
  variant?: Variant;
  size?: Size;
  icon?: LucideIcon;
  loading?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function AppButton({ label, variant = 'primary', size = 'md', icon: Icon, loading, disabled, fullWidth, style, ...props }: AppButtonProps) {
  const { colors, radius } = useTheme();
  const inactive = disabled || loading;
  const palette = {
    primary: { bg: colors.primary, pressed: colors.primaryPressed, fg: colors.onPrimary, border: colors.primary },
    secondary: { bg: colors.surface, pressed: colors.surfacePressed, fg: colors.text, border: colors.border },
    tinted: { bg: colors.primarySoft, pressed: colors.surfacePressed, fg: colors.primary, border: colors.primarySoft },
    ghost: { bg: 'transparent', pressed: colors.surfacePressed, fg: colors.primary, border: 'transparent' },
    destructive: { bg: colors.errorSoft, pressed: colors.surfacePressed, fg: colors.error, border: colors.errorSoft },
  }[variant];
  const height = { sm: 36, md: touchTarget + 4, lg: 54 }[size];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      hitSlop={size === 'sm' ? 6 : 0}
      style={({ pressed }) => [{
        minHeight: height, paddingHorizontal: size === 'sm' ? 12 : 18, borderRadius: radius.md, borderWidth: 1,
        borderColor: palette.border, backgroundColor: pressed ? palette.pressed : palette.bg,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
        opacity: disabled ? 0.45 : 1, alignSelf: fullWidth ? 'stretch' : undefined,
      }, style]}
      {...props}>
      {loading ? <ActivityIndicator color={palette.fg} size="small" /> : Icon ? <Icon size={size === 'sm' ? 16 : 18} color={palette.fg} strokeWidth={2.2} /> : null}
      <AppText variant={size === 'sm' ? 'footnote' : 'callout'} weight="semibold" color={palette.fg} numberOfLines={1}>{label}</AppText>
    </Pressable>
  );
}

export type AppIconButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  icon: LucideIcon;
  label: string;
  variant?: 'plain' | 'filled' | 'tinted';
  size?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
};

export function AppIconButton({ icon: Icon, label, variant = 'plain', size = 20, color, disabled, style, ...props }: AppIconButtonProps) {
  const { colors } = useTheme();
  const bg = variant === 'filled' ? colors.primary : variant === 'tinted' ? colors.primarySoft : 'transparent';
  const fg = color ?? (variant === 'filled' ? colors.onPrimary : variant === 'tinted' ? colors.primary : colors.text);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [{
        width: touchTarget, height: touchTarget, borderRadius: touchTarget / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: pressed ? colors.surfacePressed : bg, opacity: disabled ? 0.4 : 1,
      }, style]}
      {...props}>
      <Icon size={size} color={fg} strokeWidth={2} />
    </Pressable>
  );
}

export function AppFab({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const { colors, elevation } = useTheme();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: 20, bottom: 20 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [{
          width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
          backgroundColor: pressed ? colors.primaryPressed : colors.primary, shadowColor: colors.shadow,
        }, elevation.medium]}>
        <Icon size={24} color={colors.onPrimary} strokeWidth={2.4} />
      </Pressable>
    </View>
  );
}
