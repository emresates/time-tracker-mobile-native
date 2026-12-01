import { Text, type TextProps, type TextStyle } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { fontWeight as weights, type TypographyVariant } from '@/theme/tokens';

export type TextTone = 'primary' | 'secondary' | 'tertiary' | 'accent' | 'success' | 'warning' | 'error' | 'onPrimary';

export type AppTextProps = TextProps & {
  variant?: TypographyVariant;
  tone?: TextTone;
  color?: string;
  weight?: keyof typeof weights;
  align?: TextStyle['textAlign'];
  tabular?: boolean;
  strike?: boolean;
};

export function AppText({ variant = 'body', tone = 'primary', color, weight, align, tabular, strike, style, ...props }: AppTextProps) {
  const { colors, typography } = useTheme();
  const toneColor = {
    primary: colors.text, secondary: colors.textSecondary, tertiary: colors.textTertiary, accent: colors.primary,
    success: colors.success, warning: colors.warning, error: colors.error, onPrimary: colors.onPrimary,
  }[tone];
  return (
    <Text
      maxFontSizeMultiplier={variant === 'display' || variant === 'largeTitle' ? 1.3 : 1.8}
      {...props}
      style={[
        typography[variant],
        { color: color ?? toneColor },
        weight && { fontWeight: weights[weight] },
        align && { textAlign: align },
        tabular && { fontVariant: ['tabular-nums'] },
        strike && { textDecorationLine: 'line-through' },
        style,
      ]}
    />
  );
}
