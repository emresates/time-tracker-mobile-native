import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { NightSurface, night } from '@/components/brand/NightSurface';
import { AppText } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { formatDuration, formatPercent } from '@/utils/format';

type Props = {
  total: number;
  /** Relative change against the previous period up to the same point, or null without a baseline. */
  change: number | null;
  average: number;
  activeDays: number;
  totalDays: number;
  /** Seconds per bucket; null for buckets still in the future. */
  series: (number | null)[];
  labels: string[];
};

/**
 * The period at a glance on the night surface: total, change, daily average and a compact bar strip (the busiest
 * bucket in white). The full chart with axes and values follows below it; this one is decorative for screen readers.
 */
export function PeriodHero({ total, change, average, activeDays, totalDays, series, labels }: Props) {
  const { t } = useTranslation();
  const { radius, elevation, colors } = useTheme();
  const max = Math.max(1, ...series.map(value => value ?? 0));
  const best = series.reduce<number>((at, value, index) => ((value ?? 0) > (series[at] ?? 0) ? index : at), 0);
  const showLabels = series.length <= 12;

  const flat = change !== null && Math.abs(change) < 0.005;
  const up = (change ?? 0) > 0;
  const TrendIcon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;
  const trendColor = flat ? night.textSecondary : up ? '#7BE0B0' : '#FF9AA2';
  const trendLabel = change === null ? t('insights.noBaseline')
    : flat ? t('insights.trendFlat') : t(up ? 'insights.trendUp' : 'insights.trendDown', { value: formatPercent(Math.abs(change)) });

  return (
    <View style={[{ borderRadius: radius.xl, borderWidth: 1, borderColor: night.border, backgroundColor: night.base, padding: 18, gap: 16 }, elevation.medium, { shadowColor: colors.primary }]}>
      <NightSurface glow={colors.primary} glowOpacity={0.4} radius={radius.xl - 1} />
      <View style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppText variant="overline" color={night.textTertiary}>{t('insights.total')}</AppText>
          <View accessible accessibilityLabel={trendLabel}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: night.control }}>
            {change === null ? null : <TrendIcon size={13} color={trendColor} strokeWidth={2.6} />}
            <AppText variant="caption" weight="semibold" color={change === null ? night.textSecondary : trendColor}>
              {change === null ? t('insights.noBaseline') : flat ? '0%' : formatPercent(Math.abs(change))}
            </AppText>
          </View>
        </View>
        <AppText variant="display" tabular color={night.text}>{formatDuration(total, { compact: true })}</AppText>
        <AppText variant="footnote" color={night.textSecondary}>
          {t('insights.dailyAverage')} {formatDuration(average, { compact: true })} · {t('insights.activeDays', { count: activeDays, total: totalDays })}
        </AppText>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 64, gap: series.length > 20 ? 2 : 6 }}>
          {series.map((value, index) => (
            <View key={index} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>
              <View style={{
                height: value === null ? 3 : Math.max(3, (value / max) * 64), borderRadius: series.length > 20 ? 2 : 4,
                backgroundColor: value === null ? 'rgba(255,255,255,0.08)' : index === best && value > 0 ? '#FFFFFF' : 'rgba(158,172,255,0.55)',
              }} />
            </View>
          ))}
        </View>
        {showLabels ? (
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {labels.map((label, index) => (
              <AppText key={index} variant="caption" align="center" color={index === best && (series[index] ?? 0) > 0 ? night.text : night.textTertiary}
                numberOfLines={1} style={{ flex: 1, fontSize: 11 }}>{label}</AppText>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}
