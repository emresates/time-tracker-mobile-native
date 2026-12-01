import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';
import { formatPercent } from '@/utils/format';
import { AppText } from './AppText';

/** Compact metric: label above, value below. Used in rows, not as a stack of big cards. */
export function StatCard({ label, value, detail, trend, accent }: { label: string; value: string; detail?: string; trend?: ReactNode; accent?: string }) {
  const { spacing } = useTheme();
  return (
    <View accessible accessibilityLabel={[label, value, detail].filter(Boolean).join(', ')} style={{ flex: 1, gap: spacing.xxs, minWidth: 72 }}>
      <AppText variant="caption" tone="secondary" numberOfLines={1}>{label}</AppText>
      <AppText variant="title" tabular numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} color={accent}>{value}</AppText>
      {detail || trend ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {trend}
          {detail ? <AppText variant="caption" tone="tertiary" numberOfLines={1} style={{ flexShrink: 1 }}>{detail}</AppText> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Row of stats inside one surface with vertical hairlines. */
export function StatRow({ children }: { children: ReactNode }) {
  const { colors, radius } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16, padding: 16, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
      {children}
    </View>
  );
}

/**
 * Change versus a previous period. `higherIsBetter` decides the color; the arrow and text carry the meaning,
 * so color is never the only signal.
 */
export function TrendIndicator({ change, higherIsBetter = true }: { change: number | null; higherIsBetter?: boolean }) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  if (change === null) return <AppText variant="caption" tone="tertiary">{t('insights.noBaseline')}</AppText>;
  const flat = Math.abs(change) < 0.005;
  const up = change > 0;
  const good = flat ? null : up === higherIsBetter;
  const color = good === null ? colors.textSecondary : good ? colors.success : colors.error;
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  const label = flat ? t('insights.trendFlat') : t(up ? 'insights.trendUp' : 'insights.trendDown', { value: formatPercent(Math.abs(change)) });
  return (
    <View accessible accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      <Icon size={13} color={color} strokeWidth={2.6} />
      <AppText variant="caption" weight="semibold" color={color}>{flat ? '0%' : formatPercent(Math.abs(change))}</AppText>
    </View>
  );
}
