import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { G, Line, Path, Text as SvgText } from 'react-native-svg';
import { AppText } from '@/components/ui/AppText';
import { ColorDot } from '@/components/ui/controls';
import { useTheme } from '@/theme/ThemeProvider';
import { haptics } from '@/utils/haptics';

export type BarSeries = { key: string; label: string; color: string; values: (number | null)[] };

/** Path for a bar with 4px rounded data-end and a square baseline. */
function barPath(x: number, y: number, width: number, height: number) {
  const r = Math.min(4, width / 2, height);
  if (height <= 0) return '';
  return `M${x},${y + height} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + width - r},${y} Q${x + width},${y} ${x + width},${y + r} L${x + width},${y + height} Z`;
}

/**
 * Vertical bar chart, one or two grouped series on one value axis (never a second scale).
 * Drag across the plot to inspect a column; the selection is announced as text above the plot.
 * `null` values are drawn as gaps, not zero: missing data is never presented as a measurement.
 */
export function BarChart({ labels, series, formatValue, formatAxis, height = 168, labelEvery, summary, initialSelection = null, reference }: {
  labels: string[];
  series: BarSeries[];
  formatValue: (value: number) => string;
  formatAxis?: (value: number) => string;
  height?: number;
  labelEvery?: number;
  /** Text summary for screen readers, e.g. "Total 12 h, highest Tuesday". */
  summary: string;
  initialSelection?: number | null;
  reference?: { value: number; label: string };
}) {
  const { colors, typography } = useTheme();
  const { t } = useTranslation();
  const [width, setWidth] = useState(0);
  const [selected, setSelected] = useState<number | null>(initialSelection);
  const count = labels.length;
  const axisWidth = 40;
  const plotWidth = Math.max(0, width - axisWidth);
  const plotTop = 8;
  const plotHeight = height - 26;
  const max = Math.max(1, reference?.value ?? 0, ...series.flatMap(item => item.values.map(value => value ?? 0)));
  const niceMax = niceCeil(max);
  const step = count ? plotWidth / count : 0;
  const groupGap = Math.min(10, step * 0.28);
  const barWidth = Math.max(2, (step - groupGap) / series.length - (series.length > 1 ? 2 : 0));
  const every = labelEvery ?? Math.max(1, Math.ceil(count / 7));
  const yOf = (value: number) => plotTop + plotHeight - (value / niceMax) * plotHeight;

  const pick = (event: GestureResponderEvent) => {
    if (!step) return;
    const index = Math.max(0, Math.min(count - 1, Math.floor(event.nativeEvent.locationX / step)));
    if (index !== selected) { haptics.selection(); setSelected(index); }
  };

  const active = selected !== null && selected < count ? selected : null;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ minHeight: 40, justifyContent: 'flex-end' }} accessibilityLiveRegion="polite">
        {active !== null ? (
          <View style={{ gap: 2 }}>
            <AppText variant="caption" tone="secondary">{labels[active]}</AppText>
            <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
              {series.map(item => (
                <View key={item.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {series.length > 1 ? <ColorDot color={item.color} size={8} /> : null}
                  <AppText variant="headline" tabular>
                    {item.values[active] === null ? t('charts.noData') : formatValue(item.values[active] ?? 0)}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        ) : <AppText variant="caption" tone="tertiary">{t('charts.dragToInspect')}</AppText>}
      </View>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={summary}
        onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        style={{ height }}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            {[0, 0.5, 1].map(fraction => {
              const y = yOf(niceMax * fraction);
              return (
                <Line key={fraction} x1={0} x2={plotWidth} y1={y} y2={y} stroke={colors.border} strokeWidth={1}
                  strokeDasharray={fraction === 0 ? undefined : '3 4'} />
              );
            })}
            {[0.5, 1].map(fraction => (
              <SvgText key={fraction} x={width - 2} y={yOf(niceMax * fraction) + 4} fontSize={typography.caption.fontSize}
                fill={colors.textTertiary} textAnchor="end">{(formatAxis ?? formatValue)(niceMax * fraction)}</SvgText>
            ))}
            {reference && reference.value > 0 ? (
              <Line x1={0} x2={plotWidth} y1={yOf(reference.value)} y2={yOf(reference.value)} stroke={colors.textSecondary} strokeWidth={1.5} strokeDasharray="5 4" />
            ) : null}
            {labels.map((label, index) => {
              const groupX = index * step + groupGap / 2;
              return (
                <G key={label + index}>
                  {active === index ? (
                    <Path d={`M${index * step},${plotTop} h${step} v${plotHeight} h${-step} Z`} fill={colors.surfaceSecondary} />
                  ) : null}
                  {series.map((item, seriesIndex) => {
                    const value = item.values[index];
                    if (value === null || value <= 0) return null;
                    const x = groupX + seriesIndex * (barWidth + 2);
                    const y = yOf(value);
                    return (
                      <Path key={item.key} d={barPath(x, y, barWidth, plotTop + plotHeight - y)} fill={item.color}
                        opacity={active === null || active === index ? 1 : 0.45} />
                    );
                  })}
                  {/* The last label is added only when it is far enough from the previous one not to overlap it. */}
                  {index % every === 0 || (index === count - 1 && index % every > every / 2) ? (
                    <SvgText x={index * step + step / 2} y={height - 6} fontSize={typography.caption.fontSize}
                      fill={active === index ? colors.text : colors.textTertiary} textAnchor="middle">{label}</SvgText>
                  ) : null}
                </G>
              );
            })}
          </Svg>
        ) : null}
        <View
          style={{ position: 'absolute', left: 0, top: 0, width: plotWidth, height }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={pick}
          onResponderMove={pick}
        />
      </View>
      {series.length > 1 || reference ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
          {series.length > 1 ? series.map(item => (
            <View key={item.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <ColorDot color={item.color} size={8} />
              <AppText variant="caption" tone="secondary">{item.label}</AppText>
            </View>
          )) : null}
          {reference ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 14, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: colors.textSecondary }} />
              <AppText variant="caption" tone="secondary">{reference.label}</AppText>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Rounds up to 1, 2, 2.5 or 5 × 10^n so axis labels stay readable. */
export function niceCeil(value: number) {
  if (value <= 0) return 1;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const fraction = value / base;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * base;
}
