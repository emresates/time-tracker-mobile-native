import { ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Children, Fragment, isValidElement, type PropsWithChildren, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { AppText } from './AppText';

/** Inset grouped list: rows separated by hairlines inside one rounded surface. */
export function AppListGroup({ children, header, footer, style }: PropsWithChildren<{ header?: string; footer?: string; style?: StyleProp<ViewStyle> }>) {
  const { colors, radius, spacing } = useTheme();
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <View style={[{ gap: 6 }, style]}>
      {header ? <AppText variant="overline" tone="secondary" style={{ paddingHorizontal: spacing.xs }}>{header}</AppText> : null}
      <View style={{ backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
        {items.map((child, index) => (
          <Fragment key={child.key ?? index}>
            {index > 0 ? <AppDivider inset={16} /> : null}
            {child}
          </Fragment>
        ))}
      </View>
      {footer ? <AppText variant="footnote" tone="secondary" style={{ paddingHorizontal: spacing.xs }}>{footer}</AppText> : null}
    </View>
  );
}

export function AppDivider({ inset = 0, vertical = false }: { inset?: number; vertical?: boolean }) {
  const { colors } = useTheme();
  return vertical
    ? <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: colors.border }} />
    : <View style={{ height: 1, marginLeft: inset, backgroundColor: colors.border }} />;
}

export type AppListItemProps = {
  title: string;
  subtitle?: string;
  value?: string;
  icon?: LucideIcon;
  iconColor?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  chevron?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  titleLines?: number;
};

export function AppListItem({
  title, subtitle, value, icon: Icon, iconColor, leading, trailing, onPress, onLongPress, chevron, destructive, disabled,
  accessibilityHint, titleLines = 1,
}: AppListItemProps) {
  const { colors } = useTheme();
  const content = (
    <>
      {leading ?? (Icon ? (
        <View style={{ width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: iconColor ? iconColor + '22' : colors.surfaceSecondary }}>
          <Icon size={17} color={destructive ? colors.error : iconColor ?? colors.textSecondary} strokeWidth={2} />
        </View>
      ) : null)}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body" tone={destructive ? 'error' : 'primary'} numberOfLines={titleLines}>{title}</AppText>
        {subtitle ? <AppText variant="footnote" tone="secondary" numberOfLines={2}>{subtitle}</AppText> : null}
      </View>
      {value ? <AppText variant="callout" tone="secondary" numberOfLines={1} style={{ maxWidth: '45%' }}>{value}</AppText> : null}
      {trailing}
      {chevron ?? !!onPress ? <ChevronRight size={18} color={colors.textTertiary} /> : null}
    </>
  );
  const style = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12, paddingHorizontal: 16, paddingVertical: 11, minHeight: 50 };
  if (!onPress && !onLongPress) return <View style={style} accessible accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, subtitle, value].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [style, { backgroundColor: pressed ? colors.surfacePressed : 'transparent', opacity: disabled ? 0.5 : 1 }]}>
      {content}
    </Pressable>
  );
}
