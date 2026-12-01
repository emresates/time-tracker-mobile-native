import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';
import { formatHourLabel } from '@/utils/format';

/**
 * Weekday × hour activity heatmap. Sequential encoding: one hue, opacity steps from the surface toward the series
 * color (five buckets so the legend can name them). Tap a cell to read its value.
 */
export function HourHeatmap({ rows, rowLabels, color, formatValue, summary }: {
  rows: number[][]; rowLabels: string[]; color: string; formatValue: (value: number) => string; summary: string;
}) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const max = Math.max(0, ...rows.flat());
  const steps = [0.12, 0.3, 0.5, 0.72, 1];
  const level = (value: number) => (value <= 0 || max <= 0 ? -1 : Math.min(4, Math.floor((value / max) * 5 - 1e-9)));
  return (
    <View style={{ gap: 8 }}>
      <View style={{ minHeight: 20 }} accessibilityLiveRegion="polite">
        {selected ? (
          <AppText variant="footnote" tabular>
            {t('charts.heatmapCell', { day: rowLabels[selected[0]], hour: formatHourLabel(selected[1]), value: formatValue(rows[selected[0]][selected[1]]) })}
          </AppText>
        ) : <AppText variant="footnote" tone="tertiary">{t('charts.tapToInspect')}</AppText>}
      </View>
      <View accessible accessibilityRole="image" accessibilityLabel={summary} style={{ gap: 2 }}>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
            <AppText variant="caption" tone="tertiary" style={{ width: 30 }} numberOfLines={1}>{rowLabels[rowIndex]}</AppText>
            {row.map((value, hour) => {
              const bucket = level(value);
              const isSelected = selected?.[0] === rowIndex && selected?.[1] === hour;
              return (
                <Pressable key={hour} accessibilityElementsHidden importantForAccessibility="no"
                  onPress={() => { haptics.selection(); setSelected(isSelected ? null : [rowIndex, hour]); }}
                  style={{ flex: 1, aspectRatio: 1, maxHeight: 16, borderRadius: 3, backgroundColor: bucket < 0 ? colors.surfaceSecondary : color,
                    opacity: bucket < 0 ? 1 : steps[bucket], borderWidth: isSelected ? 1.5 : 0, borderColor: colors.text }} />
              );
            })}
          </View>
        ))}
        <View style={{ flexDirection: 'row', marginLeft: 32 }}>
          {[0, 6, 12, 18].map(hour => (
            <AppText key={hour} variant="caption" tone="tertiary" style={{ flex: 1 }}>{String(hour).padStart(2, '0')}</AppText>
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-end' }}>
        <AppText variant="caption" tone="tertiary">{t('charts.less')}</AppText>
        {steps.map(opacity => <View key={opacity} style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: color, opacity }} />)}
        <AppText variant="caption" tone="tertiary">{t('charts.more')}</AppText>
      </View>
    </View>
  );
}
